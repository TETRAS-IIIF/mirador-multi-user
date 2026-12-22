import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import AddCommentOutlinedIcon from '@mui/icons-material/AddCommentOutlined';
import CropFreeIcon from '@mui/icons-material/CropFree';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import PlaylistPlayIcon from '@mui/icons-material/PlaylistPlay';
import RateReviewIcon from '@mui/icons-material/RateReview';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { DraftReviewDialog } from './DraftReviewDialog.tsx';
import { type ProjectReview, reviewOfBatch } from '../reviewRoute.ts';
import { getShowDrafts } from '../draftsState.ts';
import { JobDialog } from './JobDialog.tsx';
import { registerJobDialog } from '../jobDialogBridge.ts';
import { useAssistantModels } from '../useAssistantModels.ts';
import { useRegionSelection } from '../useRegionSelection.ts';
import { useAssistantJobs } from '../useAssistantJobs.ts';
import { useAssistantChat } from '../useAssistantChat.ts';
import { useMentions } from '../useMentions.ts';
import { useMyUsage } from '../useMyUsage.ts';
import { useDraftCount } from '../useDraftCount.ts';
import { useDraftActions } from '../useDraftActions.ts';
import { type AssistantPage, OUTSIDE_PROJECTS } from '../api.ts';
import type { ManifestDiff } from '../manifestProposal.ts';
import { FORM_SUGGESTIONS, PAGE_SUGGESTIONS } from '../pageContext.ts';
import {
  getManifestForm,
  setManifestForm,
  useManifestForm,
  useManifestPage,
} from '../manifestFormBridge.ts';
import { AssistantModelSelect } from './AssistantModelSelect.tsx';
import { AssistantJobList } from './AssistantJobList.tsx';
import { AssistantHistoryMenu } from './AssistantHistoryMenu.tsx';
import { MentionLookupProvider } from './MentionChip.tsx';
import { AssistantChatItem } from './AssistantChatItem.tsx';
import { AssistantComposer } from './AssistantComposer.tsx';
import { UsageLine } from './UsageLine.tsx';
import { JobStatusCard } from './JobStatus.tsx';
import { JobState } from '../jobs.ts';
import { refreshCanvas, viewerContext } from '../viewerBridge.ts';
import { reviewBatchOnPage } from '../uiBridge.ts';

/** What the collapsed dock shows: drafts waiting for review, jobs. */
export type AssistantStatus = { draftCount: number; jobs: JobState[] };

interface AssistantPanelProps {
  /**
   * The open project, if any. It may change while the panel is mounted: the
   * conversation goes on, and the project tools follow.
   */
  projectId?: number;
  /** Its title, for the header. */
  projectTitle?: string;
  /** Outside a project: the MMU page the user is on. */
  page?: AssistantPage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  language: string;
  /** Collapses the dock (the panel stays mounted). */
  onClose: () => void;
  /** Drafts and jobs, for the collapsed dock's badges. */
  onStatusChange?: (status: AssistantStatus) => void;
  /** Opens the review dialog each time it changes (strip button); 0: never. */
  reviewRequest?: number;
  /**
   * The review queue the address opens (`?review=1&batch=…`), null: closed.
   * Given with `onReviewChange`, the queue follows the address.
   */
  review?: ProjectReview | null;
  /** Opens (filters) or closes (null) the review queue, in the address. */
  onReviewChange?: (review: ProjectReview | null) => void;
  /** The signed-in user: their projects and metadata formats can be mentioned. */
  userId?: number;
  /** The user's media, already loaded by the page: they can be mentioned. */
  medias?: { id: number; title: string; mediaTypes?: string }[];
  manifests?: { id: number; title: string; thumbnailUrl?: string }[];
  /** Outside a project: the current background job (started in a project). */
  job?: JobState | null;
  jobProjectId?: number;
  jobProjectTitle?: string;
  /** Takes the user to the job's project (its Open button). */
  onOpenJobProject?: () => void;
  onDismissJob?: () => void;
}

/**
 * The assistant's conversation, the same on every page and in every
 * project. In a project, the project tools are on: region selection,
 * drafts, background jobs, review queue, viewer actions. Outside, the page
 * the user is on, the manifest form, the current job and page suggestions.
 */
export function AssistantPanel({
  projectId: openProjectId,
  projectTitle,
  page = 'projects',
  viewer,
  language,
  onClose,
  onStatusChange,
  reviewRequest = 0,
  review: routeReview,
  onReviewChange,
  userId,
  medias,
  manifests,
  job,
  jobProjectId,
  jobProjectTitle,
  onOpenJobProject,
  onDismissJob,
}: AssistantPanelProps) {
  const { t } = useTranslation();
  const projectId =
    openProjectId === OUTSIDE_PROJECTS ? undefined : openProjectId;
  const inProject = projectId !== undefined;
  const [jobDialogOpen, setJobDialogOpen] = useState(false);
  /** The review dialog, if open, and its filters (a batch, uncertain…). */
  const [localReview, setLocalReview] = useState<ProjectReview | null>(null);
  const review = onReviewChange ? (routeReview ?? null) : localReview;
  /** Opens the review dialog on one batch (or its uncertain drafts). */
  const setReview = useCallback(
    (next: { batchId?: number; uncertain?: boolean } | null) => {
      const filters = next === null ? null : reviewOfBatch(next);
      if (onReviewChange) onReviewChange(filters);
      else setLocalReview(filters);
    },
    [onReviewChange],
  );
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const showDrafts = useCallback(
    () => (projectId !== undefined ? getShowDrafts(projectId) : false),
    [projectId],
  );

  const { models, model, chooseModel } = useAssistantModels();
  const region = useRegionSelection(viewer, projectId);
  const { jobs, followJob, dismissJob, renameJob } = useAssistantJobs(
    viewer,
    projectId,
    showDrafts,
    (batchId) => setReview({ batchId }),
  );
  const mentions = useMentions({
    viewer: inProject ? viewer : undefined,
    userId,
    medias,
    manifests,
  });
  // The manifest form open with the assistant (Manifests page), if any.
  const form = useManifestForm();
  const manifestPage = useManifestPage();
  const onManifestSaved = useCallback(
    (id: number) => getManifestForm()?.onSaved?.(id),
    [],
  );
  const formHere = inProject ? null : form;
  const chat = useAssistantChat({
    projectId,
    page: formHere?.page ?? page,
    mmuManifestId: formHere?.mmuManifestId,
    onManifestSaved,
    viewer: inProject ? viewer : undefined,
    language,
    model,
    showDrafts,
    regionFor: region.regionFor,
    followJob,
    encodeInput: mentions.encode,
  });
  const { items, running, send, setItems } = chat;
  const usage = useMyUsage(running);
  const { draftCount, updateDraftCount } = useDraftCount(projectId, running);
  const drafts = useDraftActions({
    projectId,
    viewer: inProject ? viewer : undefined,
    showDrafts,
    setItems,
    onDecided: updateDraftCount,
  });

  useEffect(() => {
    onStatusChange?.({ draftCount, jobs });
  }, [onStatusChange, draftCount, jobs]);

  useEffect(() => {
    if (reviewRequest > 0) setReview({});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each new request only
  }, [reviewRequest]);

  // "Start an assistant job" from the search box, while a project is open.
  useEffect(() => {
    if (projectId === undefined) return;
    return registerJobDialog(() => setJobDialogOpen(true));
  }, [projectId]);

  useEffect(() => {
    // Scroll the message list only (scrollIntoView would also scroll the page).
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [items]);

  // A proposal handed over by a project's assistant is already in the form.
  useEffect(() => {
    if (!formHere?.initialProposal) return;
    const diff = formHere.initialProposal;
    setItems((prev) => [...prev, { kind: 'manifest', diff, applied: true }]);
    setManifestForm({ ...formHere, initialProposal: null });
  }, [formHere, setItems]);

  const proposalAction = (index: number, diff: ManifestDiff) => {
    if (formHere) {
      return {
        label: t(
          formHere.page === 'manifest-edit'
            ? 'assistant.showInForm'
            : 'assistant.fillForm',
        ),
        onClick: () => {
          formHere.onProposal(diff);
          setItems((prev) =>
            prev.map((item, i) =>
              i === index && item.kind === 'manifest'
                ? { ...item, applied: true }
                : item,
            ),
          );
        },
      };
    }
    // On the Manifests page: open the creation form with it.
    if (!inProject && manifestPage && diff.newCanvases?.length) {
      return {
        label: t('assistant.reviewAndCreate'),
        onClick: () => manifestPage.openCreation(diff),
      };
    }
    return undefined;
  };

  // Where the user is, in the header: "Assistant · <context>".
  const context = inProject
    ? projectTitle
    : formHere
      ? formHere.page === 'manifest-edit'
        ? t('assistant.contextManifestEdit', { title: formHere.title ?? '' })
        : t('assistant.contextManifestCreate')
      : t(`assistant.pageName.${page}`);
  const title = context
    ? `${t('assistant.title')} · ${context}`
    : t('assistant.title');

  // The assistant's own follow-ups first; outside a project, else what fits
  // the page.
  const suggestions =
    chat.suggestions.length > 0 || inProject
      ? chat.suggestions
      : (formHere
          ? FORM_SUGGESTIONS[formHere.page]
          : PAGE_SUGGESTIONS[page]
        ).map((key) => t(`assistant.pageSuggestion.${key}`));
  const emptyText = inProject
    ? t('assistant.empty')
    : !formHere
      ? t('assistant.emptyOutsideProject')
      : t(
          formHere.page === 'manifest-edit'
            ? 'assistant.manifestEditIntro'
            : 'assistant.manifestCreateIntro',
        );

  const regionLabel = t(
    region.regionSelection
      ? 'assistant.removeRegion'
      : 'assistant.selectRegion',
  );
  const showModels = models.length > 1 && model;

  return (
    <Paper
      ref={panelRef}
      square
      elevation={3}
      data-testid="assistant-panel"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        // Fills its slot of the side bar: only the message list scrolls.
        height: '100%',
        flexShrink: 0,
        overflow: 'hidden',
        width: '100%',
      }}
    >
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          px: 1,
          pt: 1,
          pb: inProject || showModels ? 0 : 1,
          // Every header button fits the panel's width.
          '& .MuiIconButton-root': { p: 0.75 },
        }}
      >
        <AutoAwesomeIcon color="primary" sx={{ mx: 0.5 }} />
        <Typography
          variant="subtitle1"
          noWrap
          title={title}
          data-testid="assistant-title"
          sx={{ flex: 1, minWidth: 0 }}
        >
          {title}
        </Typography>
        <AssistantHistoryMenu
          currentId={chat.conversationId}
          disabled={running}
          onOpen={chat.openConversation}
          onRenamed={(id, renamed) => {
            if (id === chat.conversationId) chat.setTitle(renamed);
          }}
          onDeleted={(id) => {
            if (id === chat.conversationId) chat.forgetConversation();
          }}
        />
        <Tooltip title={t('assistant.newChat')}>
          <span>
            <IconButton
              aria-label={t('assistant.newChat')}
              data-assistant-target="assistant.new"
              disabled={running}
              onClick={chat.newChat}
            >
              <AddCommentOutlinedIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip
          title={`${t('assistant.collapse')} (${t('assistant.shortcut')})`}
        >
          <IconButton aria-label={t('assistant.collapse')} onClick={onClose}>
            <KeyboardDoubleArrowRightIcon />
          </IconButton>
        </Tooltip>
      </Stack>
      {(inProject || showModels) && (
        <Stack
          direction="row"
          data-testid="assistant-toolbar"
          sx={{
            alignItems: 'center',
            px: 1,
            pb: 0.5,
            borderBottom: 1,
            borderColor: 'divider',
            '& .MuiIconButton-root': { p: 0.75 },
          }}
        >
          {inProject && (
            <>
              {/* Ask about a region of the open canvas. */}
              <Tooltip title={regionLabel}>
                <span>
                  <IconButton
                    aria-label={regionLabel}
                    data-assistant-target="assistant.region"
                    aria-pressed={region.selectingRegion}
                    color={
                      region.selectingRegion || region.regionSelection
                        ? 'primary'
                        : 'default'
                    }
                    disabled={running || !viewer}
                    onClick={region.toggleRegionSelection}
                  >
                    <CropFreeIcon />
                  </IconButton>
                </span>
              </Tooltip>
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
              <Tooltip
                title={t(
                  usage?.batchAllowed === false
                    ? 'assistantJob.notInPlan'
                    : 'assistantJob.open',
                )}
              >
                <span>
                  <IconButton
                    aria-label={t('assistantJob.open')}
                    data-assistant-target="assistant.jobs"
                    disabled={usage?.batchAllowed === false}
                    onClick={() => setJobDialogOpen(true)}
                  >
                    <PlaylistPlayIcon />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title={t('reviewQueue.open')}>
                <IconButton
                  aria-label={t('reviewQueue.open')}
                  data-assistant-target="review.open"
                  onClick={() => setReview({})}
                >
                  <Badge badgeContent={draftCount} color="warning" max={999}>
                    <RateReviewIcon />
                  </Badge>
                </IconButton>
              </Tooltip>
            </>
          )}
          <Box sx={{ flex: 1 }} />
          {showModels && (
            <AssistantModelSelect
              models={models}
              model={model}
              disabled={running}
              onChange={chooseModel}
            />
          )}
        </Stack>
      )}
      {inProject && (
        <AssistantJobList
          jobs={jobs}
          onDismiss={dismissJob}
          onRename={renameJob}
          projectId={projectId}
          onReviewBatch={(batchId, uncertain) =>
            setReview({ batchId, uncertain })
          }
          onPublished={() => {
            updateDraftCount();
            const { canvasId } = viewerContext(viewer);
            if (projectId !== undefined && canvasId)
              refreshCanvas(viewer, projectId, canvasId, showDrafts).catch(
                console.error,
              );
          }}
        />
      )}
      {!inProject && job && (
        <JobStatusCard
          job={job}
          projectId={jobProjectId}
          projectTitle={jobProjectTitle}
          onOpenProject={() => onOpenJobProject?.()}
          onDismiss={() => onDismissJob?.()}
          onReviewBatch={(batchId, uncertain) => {
            if (jobProjectId !== undefined)
              reviewBatchOnPage(jobProjectId, batchId, uncertain);
          }}
        />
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
            {emptyText}
          </Typography>
        )}
        <MentionLookupProvider lookup={mentions.lookup}>
          <Stack spacing={1}>
            {items.map((item, index) => (
              <AssistantChatItem
                key={index}
                item={item}
                models={models}
                viewer={inProject ? viewer : undefined}
                drafts={drafts}
                onAnswerConfirm={(approved) =>
                  chat.answerConfirmAt(index, approved)
                }
                projectId={projectId}
                showDrafts={showDrafts}
                onPublished={updateDraftCount}
                proposalAction={
                  item.kind === 'manifest'
                    ? proposalAction(index, item.diff)
                    : undefined
                }
              />
            ))}
            {running && <CircularProgress size={18} />}
          </Stack>
        </MentionLookupProvider>
      </Box>
      {!running && suggestions.length > 0 && (
        <Stack
          direction="row"
          spacing={0.5}
          useFlexGap
          data-testid="assistant-suggestions"
          sx={{ flexWrap: 'wrap', px: 1.5, pb: 1 }}
        >
          {suggestions.map((s) => (
            <Chip
              key={s}
              label={s}
              onClick={() => send(s)}
              size="small"
              variant="outlined"
              color={inProject ? 'default' : 'primary'}
            />
          ))}
        </Stack>
      )}
      <Divider />
      <AssistantComposer
        input={chat.input}
        onInputChange={chat.setInput}
        running={running}
        regionSelection={region.regionSelection}
        selectingRegion={region.selectingRegion}
        onClearRegion={region.clearRegion}
        onSubmit={chat.submit}
        onStop={chat.stop}
        mentions={mentions}
      />
      {chat.costUsd > 0 && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ px: 1.5, pb: usage ? 0 : 1 }}
        >
          {t('assistant.cost', { cost: chat.costUsd.toFixed(3) })}
        </Typography>
      )}
      {usage && <UsageLine usage={usage} />}
      {projectId !== undefined && (
        <>
          <JobDialog
            open={jobDialogOpen}
            onClose={() => setJobDialogOpen(false)}
            projectId={projectId}
            viewer={viewer}
            model={model}
            language={language}
            onStarted={(startedRunId, jobTitle, estimateUsd) => {
              followJob(startedRunId, jobTitle, estimateUsd);
              toast(t('assistantJob.started', { title: jobTitle }));
            }}
          />
          <DraftReviewDialog
            open={review !== null}
            onClose={() => setReview(null)}
            initialFilters={review ?? undefined}
            projectId={projectId}
            viewer={viewer}
            showDrafts={showDrafts}
            onChanged={updateDraftCount}
          />
        </>
      )}
    </Paper>
  );
}
