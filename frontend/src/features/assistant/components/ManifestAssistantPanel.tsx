import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { useTranslation } from 'react-i18next';
import {
  addNote,
  answerConfirm,
  type AssistantEvent,
  type FieldChange,
  type AssistantModel,
  getHistory,
  getModels,
  resetHistory,
  stopRun,
  streamChat,
} from '../api.ts';
import { initialModel, saveModel } from '../modelChoice.ts';
import { useFitToWindow } from '../useFitToWindow.ts';
import { AssistantMarkdown } from './AssistantMarkdown.tsx';
import { AnswerFeedback } from './AnswerFeedback.tsx';
import { ManifestProposalCard } from './ManifestProposalCard.tsx';
import { ConfirmCard } from './ConfirmCard.tsx';
import type { ManifestDiff } from '../manifestProposal.ts';
import { type Mention, requestMentions } from '../mentions.ts';
import { useMentions } from '../useMentions.ts';
import type { MediaLike } from '../mentionCandidates.ts';
import { AssistantComposer } from './AssistantComposer.tsx';
import { MessageWithMentions } from './MessageWithMentions.tsx';
import { MentionLookupProvider } from './MentionChip.tsx';

/** Conversations of the Manifests page are kept under this project id. */
export const MANIFESTS_PAGE_ID = 0;

type Item =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  | { kind: 'run'; model: string }
  | { kind: 'feedback'; runId: string }
  | { kind: 'step'; id: string; label: string; status: string }
  | { kind: 'manifest'; diff: ManifestDiff; applied: boolean }
  | {
      kind: 'confirm';
      callId: string;
      message: string;
      costUsd: number;
      changes?: FieldChange[];
      answer?: boolean;
    }
  | { kind: 'saved'; changes: FieldChange[] }
  | { kind: 'error'; message: string };

interface ManifestAssistantPanelProps {
  page: 'manifest-create' | 'manifest-edit';
  /** The manifest being edited. */
  mmuManifestId?: number;
  language: string;
  /** Puts a proposal in the form; the user reviews and saves it. */
  onProposal: (diff: ManifestDiff) => void;
  onClose: () => void;
  /** viewport: sticky, full window height; fill: the parent's height. */
  layout?: 'viewport' | 'fill';
  /** Sent once when the panel opens (e.g. from "Review and create"). */
  initialProposal?: ManifestDiff | null;
  /** The assistant saved a manifest (after the user approved). */
  onSaved?: (mmuManifestId: number) => void;
  /** The signed-in user: their projects and metadata formats can be mentioned. */
  userId?: number;
  /** The user's media and MMU manifests: they can be mentioned with @. */
  medias?: MediaLike[];
  manifests?: { id: number; title: string; thumbnailUrl?: string }[];
}

/** The assistant on the Manifests page: no project, no viewer. */
export function ManifestAssistantPanel({
  page,
  mmuManifestId,
  language,
  onProposal,
  onClose,
  layout = 'viewport',
  initialProposal,
  onSaved,
  userId,
  medias,
  manifests,
}: ManifestAssistantPanelProps) {
  const { t } = useTranslation();
  // No viewer here: manifests, media, projects and metadata formats.
  const mentions = useMentions({ userId, medias, manifests });
  const [items, setItems] = useState<Item[]>(() =>
    initialProposal
      ? [{ kind: 'manifest', diff: initialProposal, applied: true }]
      : [],
  );
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [costUsd, setCostUsd] = useState(0);
  const [models, setModels] = useState<AssistantModel[]>([]);
  const [model, setModel] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef<string | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  // Latest callback, for events handled by the stable onEvent.
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Beside the creation form: end at the bottom of the window.
  const fitHeight = useFitToWindow(panelRef, layout === 'viewport');

  useEffect(() => {
    getHistory(MANIFESTS_PAGE_ID)
      .then(({ messages }) =>
        setItems((prev) => [
          ...messages.map((m) => ({ kind: m.role, text: m.text }) as Item),
          ...prev,
        ]),
      )
      .catch(() => undefined);
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    let cancelled = false;
    getModels()
      .then((list) => {
        if (cancelled || !list || !Array.isArray(list.models)) return;
        setModels(list.models);
        setModel(initialModel(list));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [items]);

  const onEvent = useCallback((event: AssistantEvent) => {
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
          const step: Item = {
            kind: 'step',
            id: event.id,
            label: event.label,
            status: event.status,
          };
          if (index < 0) return [...prev, step];
          const next = [...prev];
          next[index] = step;
          return next;
        });
        break;
      case 'manifest_diff':
        setItems((prev) => [
          ...prev,
          { kind: 'manifest', diff: event, applied: false },
        ]);
        break;
      case 'confirm':
        setItems((prev) => [
          ...prev,
          {
            kind: 'confirm',
            callId: event.callId,
            message: event.message,
            costUsd: event.estimate.costUsd,
            changes: event.changes,
          },
        ]);
        break;
      case 'manifest_saved':
        setItems((prev) => [...prev, { kind: 'saved', changes: event.changes }]);
        onSavedRef.current?.(event.mmuManifestId);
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
          setItems((prev) => [...prev, { kind: 'feedback', runId: answered }]);
        }
        break;
      default:
        break;
    }
  }, []);

  const send = async (message: string, picked: Mention[] = []) => {
    const text = message.trim();
    if (!text || running) return;
    setInput('');
    setSuggestions([]);
    setCostUsd(0);
    setItems((prev) => [...prev, { kind: 'user', text }]);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamChat(
        {
          message: text,
          ...(model ? { model } : {}),
          context: {
            page,
            ...(mmuManifestId ? { mmuManifestId } : {}),
            language,
          },
          ...(picked.length ? { mentions: requestMentions(picked) } : {}),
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

  const submit = () => {
    if (running) {
      if (runId && input.trim()) {
        addNote(runId, input.trim()).catch(console.error);
        setItems((prev) => [...prev, { kind: 'user', text: input.trim() }]);
        setInput('');
      }
      return;
    }
    const { message, mentions: picked } = mentions.encode(input);
    send(message, picked);
  };

  const stop = () => {
    if (runId) stopRun(runId).catch(() => abortRef.current?.abort());
    else abortRef.current?.abort();
  };

  const newChat = async () => {
    await resetHistory(MANIFESTS_PAGE_ID).catch(console.error);
    setItems([]);
    setSuggestions([]);
  };

  const apply = (index: number, diff: ManifestDiff) => {
    onProposal(diff);
    setItems((prev) =>
      prev.map((item, i) =>
        i === index && item.kind === 'manifest'
          ? { ...item, applied: true }
          : item,
      ),
    );
  };

  return (
    <Paper
      ref={panelRef}
      square
      elevation={3}
      data-testid="manifest-assistant-panel"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        width: 380,
        flexShrink: 0,
        ...(layout === 'viewport'
          ? {
              height: fitHeight ?? '100vh',
              maxHeight: '100vh',
              position: 'sticky',
              top: 0,
              alignSelf: 'flex-start',
            }
          : { height: '100%' }),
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
            onChange={(e) => {
              setModel(String(e.target.value));
              saveModel(String(e.target.value));
            }}
            inputProps={{ 'aria-label': t('assistant.model') }}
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
      <Box ref={messagesRef} sx={{ flex: 1, overflowY: 'auto', p: 1.5 }}>
        {items.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            {t(
              page === 'manifest-edit'
                ? 'assistant.manifestEditIntro'
                : 'assistant.manifestCreateIntro',
            )}
          </Typography>
        )}
        <MentionLookupProvider lookup={mentions.lookup}>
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
                      <MessageWithMentions text={item.text} />
                    </Box>
                  );
                case 'assistant':
                  return <AssistantMarkdown key={index} text={item.text} />;
                case 'run':
                  return null;
                case 'feedback':
                  return <AnswerFeedback key={index} runId={item.runId} />;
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
                case 'manifest':
                  return (
                    <ManifestProposalCard
                      key={index}
                      diff={item.diff}
                      applied={item.applied}
                      action={{
                        label: t(
                          page === 'manifest-edit'
                            ? 'assistant.showInForm'
                            : 'assistant.fillForm',
                        ),
                        onClick: () => apply(index, item.diff),
                      }}
                    />
                  );
                case 'confirm':
                  return (
                    <ConfirmCard
                      key={index}
                      message={item.message}
                      costUsd={item.costUsd}
                      changes={item.changes}
                      answer={item.answer}
                      onAnswer={(approved) => {
                        if (runId)
                          answerConfirm(runId, item.callId, approved).catch(
                            console.error,
                          );
                        setItems((prev) =>
                          prev.map((i, j) =>
                            j === index ? { ...item, answer: approved } : i,
                          ),
                        );
                      }}
                    />
                  );
                case 'saved':
                  return (
                    <Alert key={index} severity="success">
                      {t('assistant.savedInMmu', { count: item.changes.length })}
                    </Alert>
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
        </MentionLookupProvider>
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
      <AssistantComposer
        input={input}
        onInputChange={setInput}
        running={running}
        onSubmit={submit}
        onStop={stop}
        mentions={mentions}
      />
      {costUsd > 0 && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ px: 1.5, pb: 1 }}
        >
          {t('assistant.cost', { cost: costUsd.toFixed(3) })}
        </Typography>
      )}
    </Paper>
  );
}
