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
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { useTranslation } from 'react-i18next';
import { type AssistantPage, OUTSIDE_PROJECTS } from '../api.ts';
import { useAssistantModels } from '../useAssistantModels.ts';
import { useAssistantChat } from '../useAssistantChat.ts';
import { useMentions } from '../useMentions.ts';
import { useMyUsage } from '../useMyUsage.ts';
import { useDraftActions } from '../useDraftActions.ts';
import { PAGE_SUGGESTIONS } from '../pageContext.ts';
import { AssistantModelSelect } from './AssistantModelSelect.tsx';
import { AssistantChatItem } from './AssistantChatItem.tsx';
import { AssistantComposer } from './AssistantComposer.tsx';
import { AssistantContextBar } from './AssistantContextBar.tsx';
import { MentionLookupProvider } from './MentionChip.tsx';
import { UsageLine } from './UsageLine.tsx';

interface AssistantGeneralPanelProps {
  /** The MMU page the user is on. */
  page: AssistantPage;
  language: string;
  /** Collapses the dock. */
  onClose: () => void;
  userId?: number;
  medias?: { id: number; title: string; mediaTypes?: string }[];
  manifests?: { id: number; title: string; thumbnailUrl?: string }[];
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
}: AssistantGeneralPanelProps) {
  const { t } = useTranslation();
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const { models, model, chooseModel } = useAssistantModels();
  const mentions = useMentions({ userId, medias, manifests });
  const chat = useAssistantChat({
    projectId: OUTSIDE_PROJECTS,
    page,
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

  useEffect(() => {
    const list = messagesRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [items]);

  // The assistant's own follow-ups first; else what fits this page.
  const suggestions =
    chat.suggestions.length > 0
      ? chat.suggestions
      : PAGE_SUGGESTIONS[page].map((key) =>
          t(`assistant.pageSuggestion.${key}`),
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
              <RestartAltIcon />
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
      <AssistantContextBar
        text={t('assistant.contextPage', {
          page: t(`assistant.pageName.${page}`),
        })}
      />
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
            {t('assistant.emptyOutsideProject')}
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
