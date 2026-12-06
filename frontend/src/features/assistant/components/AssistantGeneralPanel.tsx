import { useCallback, useEffect, useRef } from 'react';
import {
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
import { useTranslation } from 'react-i18next';
import { type AssistantPage, OUTSIDE_PROJECTS } from '../api.ts';
import type { ManifestDiff } from '../manifestProposal.ts';
import { useAssistantModels } from '../useAssistantModels.ts';
import { useAssistantChat } from '../useAssistantChat.ts';
import { useMentions } from '../useMentions.ts';
import { useMyUsage } from '../useMyUsage.ts';
import { useDraftActions } from '../useDraftActions.ts';
import { FORM_SUGGESTIONS, PAGE_SUGGESTIONS } from '../pageContext.ts';
import {
  getManifestForm,
  setManifestForm,
  useManifestForm,
  useManifestPage,
} from '../manifestFormBridge.ts';
import { AssistantModelSelect } from './AssistantModelSelect.tsx';
import { AssistantChatItem } from './AssistantChatItem.tsx';
import { AssistantComposer } from './AssistantComposer.tsx';
import { AssistantContextBar } from './AssistantContextBar.tsx';
import { MentionLookupProvider } from './MentionChip.tsx';
import { UsageLine } from './UsageLine.tsx';
import { JobStatusCard } from './JobStatus.tsx';
import type { JobState } from '../jobs.ts';

interface AssistantGeneralPanelProps {
  /** The MMU page the user is on. */
  page: AssistantPage;
  language: string;
  /** Collapses the dock. */
  onClose: () => void;
  userId?: number;
  medias?: { id: number; title: string; mediaTypes?: string }[];
  manifests?: { id: number; title: string; thumbnailUrl?: string }[];
  /** The current background job (started in a project), if any. */
  job?: JobState | null;
  jobProjectTitle?: string;
  /** Takes the user to the job's project (its Open button). */
  onOpenJobProject?: () => void;
  onDismissJob?: () => void;
}

const noDrafts = () => false;
const noRegion = () => undefined;
const noJob = () => undefined;

/**
 * The dock outside a project: one conversation for all of MMU's pages,
 * told which page the user is on. No viewer: no region, drafts or jobs.
 */
export function AssistantGeneralPanel({
  page,
  language,
  onClose,
  userId,
  medias,
  manifests,
  job,
  jobProjectTitle,
  onOpenJobProject,
  onDismissJob,
}: AssistantGeneralPanelProps) {
  const { t } = useTranslation();
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const { models, model, chooseModel } = useAssistantModels();
  const mentions = useMentions({ userId, medias, manifests });
  // The manifest form open with the assistant (Manifests page), if any.
  const form = useManifestForm();
  const manifestPage = useManifestPage();
  const onManifestSaved = useCallback(
    (id: number) => getManifestForm()?.onSaved?.(id),
    [],
  );
  const chat = useAssistantChat({
    projectId: OUTSIDE_PROJECTS,
    page: form?.page ?? page,
    mmuManifestId: form?.mmuManifestId,
    onManifestSaved,
    viewer: undefined,
    language,
    model,
    showDrafts: noDrafts,
    regionFor: noRegion,
    followJob: noJob,
    encodeInput: mentions.encode,
  });
  const { items, running, send } = chat;
  const usage = useMyUsage(running);
  const onDecided = useCallback(() => undefined, []);
  const drafts = useDraftActions({
    projectId: OUTSIDE_PROJECTS,
    viewer: undefined,
    showDrafts: noDrafts,
    setItems: chat.setItems,
    onDecided,
  });

  // A proposal handed over by a project's assistant is already in the form.
  const { setItems } = chat;
  useEffect(() => {
    if (!form?.initialProposal) return;
    const diff = form.initialProposal;
    setItems((prev) => [...prev, { kind: 'manifest', diff, applied: true }]);
    setManifestForm({ ...form, initialProposal: null });
  }, [form, setItems]);

  const proposalAction = (index: number, diff: ManifestDiff) => {
    if (form) {
      return {
        label: t(
          form.page === 'manifest-edit'
            ? 'assistant.showInForm'
            : 'assistant.fillForm',
        ),
        onClick: () => {
          form.onProposal(diff);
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
    if (manifestPage && diff.newCanvases?.length) {
      return {
        label: t('assistant.reviewAndCreate'),
        onClick: () => manifestPage.openCreation(diff),
      };
    }
    return undefined;
  };

  useEffect(() => {
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [items]);

  // The assistant's own follow-ups first; else what fits this page.
  const suggestions =
    chat.suggestions.length > 0
      ? chat.suggestions
      : (form ? FORM_SUGGESTIONS[form.page] : PAGE_SUGGESTIONS[page]).map(
          (key) => t(`assistant.pageSuggestion.${key}`),
        );
  const contextText = !form
    ? t('assistant.contextPage', { page: t(`assistant.pageName.${page}`) })
    : form.page === 'manifest-edit'
      ? t('assistant.contextManifestEdit', { title: form.title ?? '' })
      : t('assistant.contextManifestCreate');
  const emptyText = !form
    ? t('assistant.emptyOutsideProject')
    : t(
        form.page === 'manifest-edit'
          ? 'assistant.manifestEditIntro'
          : 'assistant.manifestCreateIntro',
      );

  return (
    <Paper
      square
      elevation={0}
      data-testid="assistant-general-panel"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        width: 380,
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          px: 1,
          py: 1,
          '& .MuiIconButton-root': { p: 0.75 },
        }}
      >
        <AutoAwesomeIcon color="primary" sx={{ mx: 0.5 }} />
        <Typography variant="subtitle1" sx={{ flex: 1 }}>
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
      <AssistantContextBar text={contextText} />
      {job && (
        <JobStatusCard
          job={job}
          projectTitle={jobProjectTitle}
          onOpenProject={() => onOpenJobProject?.()}
          onDismiss={() => onDismissJob?.()}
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
                viewer={undefined}
                drafts={drafts}
                onAnswerConfirm={(approved) =>
                  chat.answerConfirmAt(index, approved)
                }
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
              color="primary"
            />
          ))}
        </Stack>
      )}
      <Divider />
      <AssistantComposer
        input={chat.input}
        onInputChange={chat.setInput}
        running={running}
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
    </Paper>
  );
}
