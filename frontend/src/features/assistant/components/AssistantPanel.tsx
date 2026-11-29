import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  ButtonBase,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import StopIcon from '@mui/icons-material/Stop';
import CloseIcon from '@mui/icons-material/Close';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import PlaylistPlayIcon from '@mui/icons-material/PlaylistPlay';
import toast from 'react-hot-toast';
import RateReviewIcon from '@mui/icons-material/RateReview';
import CropFreeIcon from '@mui/icons-material/CropFree';
import { addCompanionWindow } from 'mirador';
import { useTranslation } from 'react-i18next';
import {
  addNote,
  answerConfirm,
  answerViewer,
  type AssistantEvent,
  type Region,
  type AssistantModel,
  followRun,
  getHistory,
  getModels,
  getMyUsage,
  listRuns,
  resetHistory,
  stopRun,
  streamChat,
  type UsageStatus,
} from '../api.ts';
import {
  acceptAnnotation,
  countAnnotations,
  deleteAnnotation,
  updateAnnotation,
} from '../../mirador/api/annotationApi.ts';
import { DraftEditForm } from './DraftEditForm.tsx';
import { withEditedContent } from '../draftEdit.ts';
import { DraftReviewDialog } from './DraftReviewDialog.tsx';
import { getShowDrafts } from '../draftsState.ts';
import { AnswerFeedback } from './AnswerFeedback.tsx';
import { applyJobEvent, type JobState, newJob } from '../jobs.ts';
import { JobDialog } from './JobDialog.tsx';
import { draftTags, draftText } from '../draftContent.ts';
import { uncertainty } from '../uncertainty.ts';
import { AssistantMarkdown } from './AssistantMarkdown.tsx';
import { pickModel, saveModel, savedModel } from '../modelChoice.ts';
import {
  activeWindow,
  clearRegionOverlay,
  refreshCanvas,
  runViewerAction,
  showAnnotation,
  selectRegion,
  viewerContext,
} from '../viewerBridge.ts';

type DraftEvent = Extract<AssistantEvent, { type: 'draft' }>;
type Item =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  /** Start of an answer: which model writes it. */
  | { kind: 'run'; model: string }
  /** After an answer: thumbs up / down. */
  | { kind: 'feedback'; runId: string }
  | { kind: 'step'; id: string; label: string; status: string; detail?: string }
  | {
      kind: 'draft';
      draft: DraftEvent;
      state: 'pending' | 'accepted' | 'rejected';
    }
  | {
      kind: 'confirm';
      callId: string;
      message: string;
      costUsd: number;
      answered?: boolean;
    }
  | {
      kind: 'manifest';
      diff: Extract<AssistantEvent, { type: 'manifest_diff' }>;
    }
  | { kind: 'error'; message: string };

interface AssistantPanelProps {
  projectId: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  language: string;
  onClose: () => void;
}

/** Side panel to chat with the assistant about the open project. */
export function AssistantPanel({
  projectId,
  viewer,
  language,
  onClose,
}: AssistantPanelProps) {
  const { t } = useTranslation();
  const [items, setItems] = useState<Item[]>([]);
  const [input, setInput] = useState('');
  const [runId, setRunId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [costUsd, setCostUsd] = useState(0);
  const [usage, setUsage] = useState<UsageStatus | null>(null);
  const [models, setModels] = useState<AssistantModel[]>([]);
  const [model, setModel] = useState<string | null>(null);
  // A region of the open canvas the next messages are about.
  const [regionSelection, setRegionSelection] = useState<{
    canvasId: string;
    region: Region;
  } | null>(null);
  const [selectingRegion, setSelectingRegion] = useState(false);
  const stopSelectingRef = useRef<(() => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Background jobs of the project, followed while the panel is open.
  const [jobs, setJobs] = useState<JobState[]>([]);
  const [jobDialogOpen, setJobDialogOpen] = useState(false);
  const jobFollowers = useRef(new Map<string, AbortController>());
  const runIdRef = useRef<string | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    getHistory(projectId)
      // Prepend: the user may have sent a message before history arrived.
      .then(({ messages }) =>
        setItems((prev) => [
          ...messages.map((m) => ({ kind: m.role, text: m.text }) as Item),
          ...prev,
        ]),
      )
      .catch(() => undefined);
    return () => {
      abortRef.current?.abort();
      stopSelectingRef.current?.();
      // The outline lives in the viewer, not in the panel: closing the panel
      // would otherwise leave it on the image with no way to remove it.
      clearRegionOverlay();
    };
  }, [projectId]);

  // Models the user may pick, and their last choice when still allowed.
  useEffect(() => {
    let cancelled = false;
    getModels()
      .then((list) => {
        // An unexpected answer (older or misconfigured assistant) must not break the panel.
        if (cancelled || !list || !Array.isArray(list.models)) return;
        setModels(list.models);
        setModel(pickModel(savedModel(), list.models, list.default));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const chooseModel = (id: string) => {
    setModel(id);
    saveModel(id);
  };

  // The user's own usage this month: on open, then after each answer.
  useEffect(() => {
    if (running) return;
    let cancelled = false;
    getMyUsage()
      .then((status) => !cancelled && setUsage(status))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [running]);

  useEffect(() => {
    // Scroll the message list only (scrollIntoView would also scroll the page).
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [items]);

  const showDrafts = useCallback(() => getShowDrafts(projectId), [projectId]);
  const [draftCount, setDraftCount] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  /** Drafts of the project waiting for review (header badge). */
  const updateDraftCount = useCallback(() => {
    countAnnotations({ projectId, status: 'draft' })
      .then(({ count }) => setDraftCount(count))
      .catch(() => undefined);
  }, [projectId]);
  useEffect(() => {
    if (!running) updateDraftCount();
  }, [running, updateDraftCount]);

  const onEvent = useCallback(
    (event: AssistantEvent) => {
      switch (event.type) {
        case 'run':
          runIdRef.current = event.runId;
          setRunId(event.runId);
          setItems((prev) => [...prev, { kind: 'run', model: event.model }]);
          break;
        case 'text':
          setItems((prev) => {
            const last = prev[prev.length - 1];
            if (last?.kind === 'assistant') {
              return [
                ...prev.slice(0, -1),
                { ...last, text: last.text + event.delta },
              ];
            }
            return [...prev, { kind: 'assistant', text: event.delta }];
          });
          break;
        case 'step':
          setItems((prev) => {
            const index = prev.findIndex(
              (i) => i.kind === 'step' && i.id === event.id,
            );
            const step: Item = { kind: 'step', ...event };
            if (index < 0) return [...prev, step];
            const next = [...prev];
            next[index] = step;
            return next;
          });
          break;
        case 'draft':
          setItems((prev) => [
            ...prev,
            { kind: 'draft', draft: event, state: 'pending' },
          ]);
          refreshCanvas(viewer, projectId, event.canvasId, showDrafts).catch(
            console.error,
          );
          break;
        case 'viewer': {
          const result = runViewerAction(viewer, event.action, event.args);
          if (runIdRef.current) {
            answerViewer(runIdRef.current, event.callId, result).catch(
              console.error,
            );
          }
          break;
        }
        case 'confirm':
          setItems((prev) => [
            ...prev,
            {
              kind: 'confirm',
              callId: event.callId,
              message: event.message,
              costUsd: event.estimate.costUsd,
            },
          ]);
          break;
        case 'manifest_diff':
          setItems((prev) => [...prev, { kind: 'manifest', diff: event }]);
          break;
        case 'suggestions':
          setSuggestions(event.actions);
          break;
        case 'usage':
          setCostUsd(event.costUsd);
          break;
        case 'error':
          setItems((prev) => [
            ...prev,
            { kind: 'error', message: event.message },
          ]);
          break;
        case 'done':
          if (runIdRef.current) {
            const answered = runIdRef.current;
            setItems((prev) => [
              ...prev,
              { kind: 'feedback', runId: answered },
            ]);
          }
          break;
      }
    },
    [viewer, projectId, showDrafts],
  );

  const toggleRegionSelection = () => {
    if (selectingRegion) {
      stopSelectingRef.current?.();
      stopSelectingRef.current = null;
      setSelectingRegion(false);
      return;
    }
    // A region is selected: the button removes it.
    if (regionSelection) {
      clearRegion();
      return;
    }
    setSelectingRegion(true);
    stopSelectingRef.current = selectRegion(
      viewer,
      (selection) => {
        stopSelectingRef.current = null;
        setSelectingRegion(false);
        setRegionSelection(selection);
      },
      () => {
        stopSelectingRef.current = null;
        setSelectingRegion(false);
      },
    );
  };

  const clearRegion = () => {
    clearRegionOverlay();
    setRegionSelection(null);
  };

  /** The selected region, if the user is still on its canvas. */
  const currentRegion = (canvasId: string | undefined) =>
    regionSelection && regionSelection.canvasId === canvasId
      ? regionSelection.region
      : undefined;

  const send = async (
    message: string,
    mode: 'careful' | 'quick' = 'careful',
  ) => {
    const text = message.trim();
    if (!text || running) return;
    setInput('');
    setSuggestions([]);
    setCostUsd(0);
    setItems((prev) => [...prev, { kind: 'user', text }]);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const window = activeWindow(viewer);
    const selected = window
      ? viewer.store.getState().windows?.[window.id]?.selectedAnnotationId
      : undefined;
    const context = viewerContext(viewer);
    const region = currentRegion(context.canvasId);
    if (regionSelection && !region) clearRegion();
    try {
      await streamChat(
        {
          message: text,
          mode,
          // "Quick" tasks keep the instance's fast model.
          ...(mode === 'careful' && model ? { model } : {}),
          context: {
            projectId,
            ...context,
            ...(region ? { region } : {}),
            ...(selected ? { annotationId: selected } : {}),
            language,
          },
        },
        onEvent,
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        setItems((prev) => [
          ...prev,
          { kind: 'error', message: t('assistant.unreachable') },
        ]);
        console.error(error);
      }
    } finally {
      setRunning(false);
      setRunId(null);
      runIdRef.current = null;
    }
  };

  /** Follows a background job: progress, drafts, a notification at the end. */
  const followJob = (runId: string, title: string) => {
    if (jobFollowers.current.has(runId)) return;
    const controller = new AbortController();
    jobFollowers.current.set(runId, controller);
    setJobs((prev) => [...prev, newJob(runId, title)]);
    const update = (event: AssistantEvent) =>
      setJobs((prev) =>
        prev.map((job) =>
          job.runId === runId ? applyJobEvent(job, event) : job,
        ),
      );
    let drafts = 0;
    followRun(
      runId,
      0,
      (event) => {
        update(event);
        if (event.type === 'draft') {
          drafts += 1;
          // Show the job's drafts on the open canvas as they come.
          if (viewerContext(viewer).canvasId === event.canvasId) {
            refreshCanvas(viewer, projectId, event.canvasId, showDrafts).catch(
              console.error,
            );
          }
        }
        if (event.type === 'done') {
          const message = t(
            event.stopReason === 'cancelled'
              ? 'assistantJob.stopped'
              : event.stopReason === 'end_turn'
                ? 'assistantJob.finished'
                : 'assistantJob.failed',
            { title, count: drafts },
          );
          if (event.stopReason === 'end_turn') toast.success(message);
          else toast(message);
        }
      },
      controller.signal,
    )
      .catch((error) => {
        if (!controller.signal.aborted) console.error(error);
      })
      .finally(() => jobFollowers.current.delete(runId));
  };

  /** Takes over an answer still running (e.g. the panel was closed meanwhile). */
  const resume = async (resumedRunId: string) => {
    setRunning(true);
    setRunId(resumedRunId);
    runIdRef.current = resumedRunId;
    setItems((prev) => [
      ...prev,
      {
        kind: 'step',
        id: `resumed-${resumedRunId}`,
        label: t('assistant.resumed'),
        status: 'done',
      },
    ]);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await followRun(resumedRunId, 0, onEvent, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) console.error(error);
    } finally {
      setRunning(false);
      setRunId(null);
      runIdRef.current = null;
    }
  };

  // On open: follow the project's running jobs, and an answer still running.
  useEffect(() => {
    let cancelled = false;
    const followers = jobFollowers.current;
    listRuns(projectId)
      .then((runs) => {
        if (cancelled) return;
        runs
          .filter((run) => run.kind === 'job' && !run.finished)
          .forEach((run) => followJob(run.runId, run.title));
        const answer = runs.find((run) => run.kind === 'chat' && !run.finished);
        if (answer) resume(answer.runId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      followers.forEach((controller) => controller.abort());
      followers.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per project; the functions only use refs and setters
  }, [projectId]);

  const stop = () => {
    if (runId) stopRun(runId).catch(() => abortRef.current?.abort());
    else abortRef.current?.abort();
  };

  const submit = () => {
    if (running) {
      if (runId && input.trim()) {
        addNote(runId, input.trim()).catch(console.error);
        setItems((prev) => [...prev, { kind: 'user', text: input.trim() }]);
        setInput('');
      }
      return;
    }
    send(input);
  };

  const setDraftState = (
    annotationId: string,
    state: 'accepted' | 'rejected',
  ) =>
    setItems((prev) =>
      prev.map((i) =>
        i.kind === 'draft' && i.draft.annotationId === annotationId
          ? { ...i, state }
          : i,
      ),
    );

  const decideDraft = async (draft: DraftEvent, accept: boolean) => {
    try {
      if (accept) await acceptAnnotation(projectId, draft.annotationId);
      else await deleteAnnotation(projectId, draft.annotationId);
      setDraftState(draft.annotationId, accept ? 'accepted' : 'rejected');
      await refreshCanvas(viewer, projectId, draft.canvasId, showDrafts);
      updateDraftCount();
    } catch (error) {
      console.error(error);
      setItems((prev) => [
        ...prev,
        { kind: 'error', message: t('assistant.actionFailed') },
      ]);
    }
  };

  /** Draft being edited in its card, and whether it's being saved. */
  const [editingDraft, setEditingDraft] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  /** Saves the text and tags edited in the card; optionally accepts. */
  const saveDraftEdit = async (
    draft: DraftEvent,
    text: string,
    tags: string[],
    accept: boolean,
  ) => {
    setSavingDraft(true);
    try {
      const row = await updateAnnotation(projectId, draft.annotationId, {
        content: withEditedContent(draft.annotation, text, tags),
      });
      const edited = { ...draft, annotation: row.content };
      setItems((prev) =>
        prev.map((i) =>
          i.kind === 'draft' && i.draft.annotationId === draft.annotationId
            ? { ...i, draft: edited }
            : i,
        ),
      );
      setEditingDraft(null);
      if (accept) await decideDraft(edited, true);
      else await refreshCanvas(viewer, projectId, draft.canvasId, showDrafts);
    } catch (error) {
      console.error(error);
      setItems((prev) => [
        ...prev,
        { kind: 'error', message: t('assistant.actionFailed') },
      ]);
    } finally {
      setSavingDraft(false);
    }
  };

  const editDraft = (draft: DraftEvent) => {
    const window = activeWindow(viewer);
    if (!window) return;
    runViewerAction(viewer, 'open_canvas', { canvas_id: draft.canvasId });
    viewer.store.dispatch(
      addCompanionWindow(window.id, {
        annotationid: draft.annotationId,
        content: 'annotationCreation',
        position: 'right',
      }),
    );
  };

  const newChat = async () => {
    await resetHistory(projectId).catch(console.error);
    setItems([]);
    setSuggestions([]);
  };

  return (
    <Paper
      square
      elevation={3}
      data-testid="assistant-panel"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        // Fixed to the window height: only the message list scrolls, so a
        // long conversation never makes the page taller.
        height: '100vh',
        maxHeight: '100vh',
        position: 'sticky',
        top: 0,
        alignSelf: 'flex-start',
        flexShrink: 0,
        overflow: 'hidden',
        width: 380,
      }}
    >
      <Stack direction="row" sx={{ alignItems: 'center', px: 1.5, py: 1 }}>
        <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>
          {t('assistant.title')}
        </Typography>
        {models.length > 1 && model && (
          <Select
            size="small"
            variant="standard"
            disableUnderline
            value={model}
            disabled={running}
            onChange={(e) => chooseModel(String(e.target.value))}
            inputProps={{ 'aria-label': t('assistant.model') }}
            data-testid="assistant-model"
            sx={{ mr: 0.5, fontSize: 14 }}
          >
            {models.map((m) => (
              <MenuItem key={m.id} value={m.id}>
                {m.label}
                <Typography
                  component="span"
                  variant="caption"
                  color="text.secondary"
                  sx={{ ml: 1 }}
                >
                  {'$'.repeat(m.costTier)}
                </Typography>
              </MenuItem>
            ))}
          </Select>
        )}
        <Tooltip title={t('assistant.suggestManifest')}>
          <span>
            <IconButton
              aria-label={t('assistant.suggestManifest')}
              disabled={running}
              onClick={() =>
                send(t('assistant.suggestManifestPrompt'), 'quick')
              }
            >
              <AutoFixHighIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t('assistantJob.open')}>
          <IconButton
            aria-label={t('assistantJob.open')}
            onClick={() => setJobDialogOpen(true)}
          >
            <PlaylistPlayIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('reviewQueue.open')}>
          <IconButton
            aria-label={t('reviewQueue.open')}
            onClick={() => setReviewOpen(true)}
          >
            <Badge badgeContent={draftCount} color="warning" max={999}>
              <RateReviewIcon />
            </Badge>
          </IconButton>
        </Tooltip>
        <Tooltip title={t('assistant.newChat')}>
          <span>
            <IconButton
              aria-label={t('assistant.newChat')}
              disabled={running}
              onClick={newChat}
            >
              <RestartAltIcon />
            </IconButton>
          </span>
        </Tooltip>
        <IconButton aria-label={t('assistant.close')} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Stack>
      <Divider />
      {jobs.length > 0 && (
        <Stack spacing={1} sx={{ px: 1.5, py: 1 }} data-testid="assistant-jobs">
          {jobs.map((job) => (
            <Paper
              key={job.runId}
              variant="outlined"
              sx={{ p: 1 }}
              data-testid="assistant-job"
            >
              <Stack direction="row" sx={{ alignItems: 'center' }} spacing={1}>
                <Typography variant="body2" sx={{ flexGrow: 1 }} noWrap>
                  {job.title}
                </Typography>
                {job.finished ? (
                  <IconButton
                    size="small"
                    aria-label={t('assistantJob.dismiss')}
                    onClick={() =>
                      setJobs((prev) =>
                        prev.filter((j) => j.runId !== job.runId),
                      )
                    }
                  >
                    <CloseIcon fontSize="small" />
                  </IconButton>
                ) : (
                  <Button
                    size="small"
                    color="error"
                    onClick={() => stopRun(job.runId).catch(console.error)}
                  >
                    {t('assistant.stop')}
                  </Button>
                )}
              </Stack>
              <LinearProgress
                variant={job.total ? 'determinate' : 'indeterminate'}
                value={job.total ? (100 * job.done) / job.total : 0}
                sx={{ my: 0.5 }}
              />
              <Typography variant="caption" color="text.secondary">
                {job.finished
                  ? t(
                      job.stopReason === 'cancelled'
                        ? 'assistantJob.stoppedShort'
                        : job.stopReason === 'end_turn'
                          ? 'assistantJob.finishedShort'
                          : 'assistantJob.failedShort',
                      { count: job.drafts },
                    )
                  : t('assistantJob.progress', {
                      done: job.done,
                      total: job.total || '…',
                      label: job.label ?? '',
                      count: job.drafts,
                    })}
              </Typography>
            </Paper>
          ))}
        </Stack>
      )}
      <Box
        ref={messagesRef}
        data-testid="assistant-messages"
        sx={{
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          px: 1.5,
          py: 1,
        }}
      >
        {items.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            {t('assistant.empty')}
          </Typography>
        )}
        <Stack spacing={1}>
          {items.map((item, index) => {
            switch (item.kind) {
              case 'user':
                return (
                  <Box
                    key={index}
                    sx={{
                      alignSelf: 'flex-end',
                      bgcolor: 'action.selected',
                      borderRadius: 2,
                      px: 1.5,
                      py: 1,
                      maxWidth: '85%',
                    }}
                  >
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                      {item.text}
                    </Typography>
                  </Box>
                );
              case 'assistant':
                return <AssistantMarkdown key={index} text={item.text} />;
              case 'feedback':
                return <AnswerFeedback key={index} runId={item.runId} />;
              case 'run':
                return (
                  <Typography
                    key={index}
                    variant="caption"
                    color="text.secondary"
                    data-testid="assistant-run-model"
                  >
                    {models.find((m) => m.id === item.model)?.label ??
                      item.model}
                  </Typography>
                );
              case 'step':
                return (
                  <Typography
                    key={index}
                    variant="caption"
                    color={item.status === 'error' ? 'error' : 'text.secondary'}
                  >
                    {item.status === 'running'
                      ? '… '
                      : item.status === 'error'
                        ? '✗ '
                        : '✓ '}
                    {item.label}
                  </Typography>
                );
              case 'draft': {
                const { draft } = item;
                return (
                  <Paper
                    key={index}
                    variant="outlined"
                    sx={{ p: 1 }}
                    data-testid="draft-card"
                  >
                    <Stack spacing={1}>
                      {editingDraft === draft.annotationId &&
                      item.state === 'pending' ? (
                        <>
                          {draft.cropUrl && (
                            <img
                              src={draft.cropUrl}
                              alt=""
                              style={{
                                maxWidth: '100%',
                                maxHeight: 160,
                                objectFit: 'contain',
                              }}
                            />
                          )}
                          <DraftEditForm
                            content={draft.annotation}
                            busy={savingDraft}
                            onCancel={() => setEditingDraft(null)}
                            onSave={(text, tags, accept) =>
                              saveDraftEdit(draft, text, tags, accept)
                            }
                            onOpenEditor={() => {
                              setEditingDraft(null);
                              editDraft(draft);
                            }}
                          />
                        </>
                      ) : (
                        <>
                          <ButtonBase
                            aria-label={t('assistant.showOnImage')}
                            title={t('assistant.showOnImage')}
                            data-testid="draft-show"
                            onClick={() =>
                              showAnnotation(viewer, {
                                id: draft.annotationId,
                                canvasId: draft.canvasId,
                                target: draft.annotation.target,
                              })
                            }
                            sx={{
                              alignItems: 'stretch',
                              borderRadius: 1,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 1,
                              textAlign: 'left',
                              '&:hover': { bgcolor: 'action.hover' },
                            }}
                          >
                            {draft.cropUrl && (
                              <img
                                src={draft.cropUrl}
                                alt=""
                                style={{
                                  maxWidth: '100%',
                                  maxHeight: 160,
                                  objectFit: 'contain',
                                }}
                              />
                            )}
                            <Typography variant="body2">
                              {draftText(draft.annotation)}
                            </Typography>
                          </ButtonBase>
                          <Stack
                            direction="row"
                            spacing={0.5}
                            sx={{ flexWrap: 'wrap' }}
                          >
                            <Chip
                              size="small"
                              color="warning"
                              variant="outlined"
                              label={t('assistant.draft')}
                            />
                            {uncertainty(draft.annotation) && (
                              <Tooltip title={uncertainty(draft.annotation)}>
                                <Chip
                                  size="small"
                                  color="error"
                                  variant="outlined"
                                  data-testid="draft-uncertain"
                                  label={t('assistant.uncertain')}
                                />
                              </Tooltip>
                            )}
                            {draftTags(draft.annotation).map((tag) => (
                              <Chip key={tag} size="small" label={tag} />
                            ))}
                          </Stack>
                          {item.state === 'pending' ? (
                            <Stack
                              direction="row"
                              spacing={1}
                              sx={{ justifyContent: 'flex-end' }}
                            >
                              <Button
                                size="small"
                                color="inherit"
                                onClick={() => decideDraft(draft, false)}
                              >
                                {t('assistant.reject')}
                              </Button>
                              <Button
                                size="small"
                                onClick={() =>
                                  setEditingDraft(draft.annotationId)
                                }
                              >
                                {t('assistant.edit')}
                              </Button>
                              <Button
                                size="small"
                                variant="contained"
                                onClick={() => decideDraft(draft, true)}
                              >
                                {t('assistant.accept')}
                              </Button>
                            </Stack>
                          ) : (
                            <Typography
                              variant="caption"
                              color="text.secondary"
                            >
                              {item.state === 'accepted'
                                ? t('assistant.accepted')
                                : t('assistant.rejected')}
                            </Typography>
                          )}
                        </>
                      )}
                    </Stack>
                  </Paper>
                );
              }
              case 'confirm':
                return (
                  <Alert
                    key={index}
                    severity="info"
                    action={
                      item.answered ? undefined : (
                        <Stack direction="row" spacing={1}>
                          {[false, true].map((approved) => (
                            <Button
                              key={String(approved)}
                              size="small"
                              color="inherit"
                              onClick={() => {
                                if (runId)
                                  answerConfirm(
                                    runId,
                                    item.callId,
                                    approved,
                                  ).catch(console.error);
                                setItems((prev) =>
                                  prev.map((i, j) =>
                                    j === index
                                      ? { ...item, answered: true }
                                      : i,
                                  ),
                                );
                              }}
                            >
                              {approved
                                ? t('assistant.yes')
                                : t('assistant.no')}
                            </Button>
                          ))}
                        </Stack>
                      )
                    }
                  >
                    {item.message}{' '}
                    {t('assistant.estimate', { cost: item.costUsd.toFixed(2) })}
                  </Alert>
                );
              case 'manifest':
                return (
                  <Paper
                    key={index}
                    variant="outlined"
                    sx={{ p: 1 }}
                    data-testid="manifest-diff"
                  >
                    <Typography variant="subtitle2">
                      {t('assistant.manifestSuggestions')}
                    </Typography>
                    {item.diff.fields.map((f) => (
                      <Box key={f.field} sx={{ mt: 1 }}>
                        <Typography variant="caption" color="text.secondary">
                          {f.field}
                        </Typography>
                        {f.current !== null &&
                          f.current !== undefined &&
                          f.current !== '' && (
                            <Typography
                              variant="body2"
                              sx={{ textDecoration: 'line-through' }}
                            >
                              {String(f.current)}
                            </Typography>
                          )}
                        <Stack
                          direction="row"
                          sx={{ alignItems: 'center' }}
                          spacing={1}
                        >
                          <Typography variant="body2" sx={{ flexGrow: 1 }}>
                            {String(f.suggested)}
                          </Typography>
                          <Button
                            size="small"
                            onClick={() =>
                              navigator.clipboard?.writeText(
                                String(f.suggested),
                              )
                            }
                          >
                            {t('assistant.copy')}
                          </Button>
                        </Stack>
                      </Box>
                    ))}
                  </Paper>
                );
              case 'error':
                return (
                  <Alert key={index} severity="error">
                    {item.message}
                  </Alert>
                );
              default:
                return null;
            }
          })}
          {running && <CircularProgress size={18} />}
        </Stack>
      </Box>
      {suggestions.length > 0 && !running && (
        <Stack
          direction="row"
          spacing={0.5}
          sx={{ flexWrap: 'wrap', px: 1.5, pb: 1 }}
          useFlexGap
        >
          {suggestions.map((s) => (
            <Chip
              key={s}
              label={s}
              onClick={() => send(s)}
              size="small"
              variant="outlined"
            />
          ))}
        </Stack>
      )}
      <Divider />
      {(selectingRegion || regionSelection) && (
        <Stack direction="row" sx={{ px: 1.5, pt: 1 }}>
          {selectingRegion ? (
            <Typography variant="caption" color="text.secondary">
              {t('assistant.selectingRegion')}
            </Typography>
          ) : (
            regionSelection && (
              <Chip
                size="small"
                icon={<CropFreeIcon />}
                data-testid="assistant-region"
                label={t('assistant.region', {
                  x: regionSelection.region.x,
                  y: regionSelection.region.y,
                  w: regionSelection.region.w,
                  h: regionSelection.region.h,
                })}
                onDelete={clearRegion}
              />
            )
          )}
        </Stack>
      )}
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'flex-end', p: 1.5 }}
      >
        <Tooltip
          title={t(
            regionSelection
              ? 'assistant.removeRegion'
              : 'assistant.selectRegion',
          )}
        >
          <span>
            <IconButton
              aria-label={t(
                regionSelection
                  ? 'assistant.removeRegion'
                  : 'assistant.selectRegion',
              )}
              aria-pressed={selectingRegion}
              color={selectingRegion || regionSelection ? 'primary' : 'default'}
              disabled={running}
              onClick={toggleRegionSelection}
            >
              <CropFreeIcon />
            </IconButton>
          </span>
        </Tooltip>
        <TextField
          fullWidth
          multiline
          maxRows={6}
          size="small"
          value={input}
          placeholder={
            running
              ? t('assistant.addWhileRunning')
              : t('assistant.placeholder')
          }
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          slotProps={{
            htmlInput: { 'aria-label': t('assistant.placeholder') },
          }}
        />
        {running ? (
          <IconButton
            aria-label={t('assistant.stop')}
            onClick={stop}
            color="error"
          >
            <StopIcon />
          </IconButton>
        ) : (
          <IconButton
            aria-label={t('assistant.send')}
            onClick={submit}
            color="primary"
          >
            <SendIcon />
          </IconButton>
        )}
      </Stack>
      {costUsd > 0 && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ px: 1.5, pb: usage ? 0 : 1 }}
        >
          {t('assistant.cost', { cost: costUsd.toFixed(3) })}
        </Typography>
      )}
      {usage && <UsageLine usage={usage} />}
      <JobDialog
        open={jobDialogOpen}
        onClose={() => setJobDialogOpen(false)}
        projectId={projectId}
        viewer={viewer}
        model={model}
        language={language}
        onStarted={(startedRunId, title) => {
          followJob(startedRunId, title);
          toast(t('assistantJob.started', { title }));
        }}
      />
      <DraftReviewDialog
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        projectId={projectId}
        viewer={viewer}
        showDrafts={showDrafts}
        onChanged={updateDraftCount}
      />
    </Paper>
  );
}

/** "This month: 120,000 tokens, about $1.40", with the quotas when set. */
function UsageLine({ usage }: { usage: UsageStatus }) {
  const { t, i18n } = useTranslation();
  const number = (n: number) => n.toLocaleString(i18n.language);
  const parts = [
    t('assistant.usageMonth', {
      tokens: number(usage.tokensThisMonth),
      cost: usage.costThisMonthUsd.toFixed(2),
    }),
  ];
  if (usage.limits.tokensPerMonth > 0) {
    parts.push(
      t('assistant.usageTokenQuota', {
        limit: number(usage.limits.tokensPerMonth),
      }),
    );
  }
  if (usage.limits.requestsPerDay > 0) {
    parts.push(
      t('assistant.usageRequestQuota', {
        used: usage.requestsToday,
        limit: usage.limits.requestsPerDay,
      }),
    );
  }
  return (
    <Typography
      variant="caption"
      color={usage.blockedReason ? 'error' : 'text.secondary'}
      sx={{ px: 1.5, pb: 1 }}
      data-testid="assistant-usage"
    >
      {parts.join(' · ')}
      {usage.blockedReason ? ` · ${usage.blockedReason}` : ''}
    </Typography>
  );
}
