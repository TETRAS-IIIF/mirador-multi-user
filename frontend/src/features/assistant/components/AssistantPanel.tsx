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
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import AddCommentOutlinedIcon from '@mui/icons-material/AddCommentOutlined';
import CropFreeIcon from '@mui/icons-material/CropFree';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import PlaylistPlayIcon from '@mui/icons-material/PlaylistPlay';
import RateReviewIcon from '@mui/icons-material/RateReview';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { DraftReviewDialog } from './DraftReviewDialog.tsx';
import { getShowDrafts } from '../draftsState.ts';
import { JobDialog } from './JobDialog.tsx';
import { useFitToWindow } from '../useFitToWindow.ts';
import { useAssistantModels } from '../useAssistantModels.ts';
import { useRegionSelection } from '../useRegionSelection.ts';
import { useAssistantJobs } from '../useAssistantJobs.ts';
import { useAssistantChat } from '../useAssistantChat.ts';
import { useMentions } from '../useMentions.ts';
import { useMyUsage } from '../useMyUsage.ts';
import { useDraftCount } from '../useDraftCount.ts';
import { useDraftActions } from '../useDraftActions.ts';
import { AssistantModelSelect } from './AssistantModelSelect.tsx';
import { AssistantJobList } from './AssistantJobList.tsx';
import { MentionLookupProvider } from './MentionChip.tsx';
import { AssistantChatItem } from './AssistantChatItem.tsx';
import { AssistantComposer } from './AssistantComposer.tsx';
import { UsageLine } from './UsageLine.tsx';
import { JobState } from '../jobs.ts';
import { AssistantContextBar } from './AssistantContextBar.tsx';

/** What the collapsed dock shows: drafts waiting for review, jobs. */
export type AssistantStatus = { draftCount: number; jobs: JobState[] };

interface AssistantPanelProps {
  projectId: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  language: string;
  /** Collapses the dock (the panel stays mounted). */
  onClose: () => void;
  /** Drafts and jobs, for the collapsed dock's badges. */
  onStatusChange?: (status: AssistantStatus) => void;
  /** What the assistant sees (shown under the header). */
  contextText?: string;
  /** The signed-in user: their projects and metadata formats can be mentioned. */
  userId?: number;
  /** The user's media, already loaded by the page: they can be mentioned. */
  medias?: { id: number; title: string; mediaTypes?: string }[];
}

/** Side panel to chat with the assistant about the open project. */
export function AssistantPanel({
  projectId,
  viewer,
  language,
  onClose,
  onStatusChange,
  contextText,
  userId,
  medias,
}: AssistantPanelProps) {
  const { t } = useTranslation();
  const [jobDialogOpen, setJobDialogOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const fitHeight = useFitToWindow(panelRef);
  const showDrafts = useCallback(() => getShowDrafts(projectId), [projectId]);

  const { models, model, chooseModel } = useAssistantModels();
  const region = useRegionSelection(viewer, projectId);
  const { jobs, followJob, dismissJob } = useAssistantJobs(
    viewer,
    projectId,
    showDrafts,
  );
  const mentions = useMentions({ viewer, userId, medias });
  const chat = useAssistantChat({
    projectId,
    viewer,
    language,
    model,
    showDrafts,
    regionFor: region.regionFor,
    followJob,
    encodeInput: mentions.encode,
  });
  const { items, running, send } = chat;
  const usage = useMyUsage(running);
  const { draftCount, updateDraftCount } = useDraftCount(projectId, running);
  const drafts = useDraftActions({
    projectId,
    viewer,
    showDrafts,
    setItems: chat.setItems,
    onDecided: updateDraftCount,
  });

  const regionLabel = t(
    region.regionSelection
      ? 'assistant.removeRegion'
      : 'assistant.selectRegion',
  );

  useEffect(() => {
    onStatusChange?.({ draftCount, jobs });
  }, [onStatusChange, draftCount, jobs]);

  useEffect(() => {
    // Scroll the message list only (scrollIntoView would also scroll the page).
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [items]);

  return (
    <Paper
      ref={panelRef}
      square
      elevation={3}
      data-testid="assistant-panel"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        // Ends at the bottom of the window: only the message list scrolls,
        // so a long conversation never makes the page taller.
        height: fitHeight ?? '100vh',
        maxHeight: '100vh',
        position: 'sticky',
        top: 0,
        alignSelf: 'flex-start',
        flexShrink: 0,
        overflow: 'hidden',
        width: 380,
      }}
    >
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          px: 1,
          py: 1,
          // Every header button fits the panel's width.
          '& .MuiIconButton-root': { p: 0.75 },
        }}
      >
        <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>
          {t('assistant.title')}
        </Typography>
        {models.length > 1 && model && (
          <AssistantModelSelect
            models={models}
            model={model}
            disabled={running}
            onChange={chooseModel}
          />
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
      {/* What the assistant sees, and asking about a region of it. */}
      <AssistantContextBar
        text={contextText ?? ''}
        action={
          <Tooltip title={regionLabel}>
            <span>
              <IconButton
                size="small"
                aria-label={regionLabel}
                aria-pressed={region.selectingRegion}
                color={
                  region.selectingRegion || region.regionSelection
                    ? 'primary'
                    : 'default'
                }
                disabled={running}
                onClick={region.toggleRegionSelection}
              >
                <CropFreeIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        }
      />
      <AssistantJobList jobs={jobs} onDismiss={dismissJob} />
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
        <MentionLookupProvider lookup={mentions.lookup}>
          <Stack spacing={1}>
            {items.map((item, index) => (
              <AssistantChatItem
                key={index}
                item={item}
                models={models}
                viewer={viewer}
                drafts={drafts}
                onAnswerConfirm={(approved) =>
                  chat.answerConfirmAt(index, approved)
                }
              />
            ))}
            {running && <CircularProgress size={18} />}
          </Stack>
        </MentionLookupProvider>
      </Box>
      {chat.suggestions.length > 0 && !running && (
        <Stack
          direction="row"
          spacing={0.5}
          sx={{ flexWrap: 'wrap', px: 1.5, pb: 1 }}
          useFlexGap
        >
          {chat.suggestions.map((s) => (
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
