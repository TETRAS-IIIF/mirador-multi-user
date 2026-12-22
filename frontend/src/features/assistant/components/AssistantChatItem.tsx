import { Alert, Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { AssistantModel } from '../api.ts';
import type { Item } from '../chatItems.ts';
import { stashManifestProposal } from '../manifestProposal.ts';
import type { useDraftActions } from '../useDraftActions.ts';
import { AnswerFeedback } from './AnswerFeedback.tsx';
import { AssistantMarkdown } from './AssistantMarkdown.tsx';
import { ConfirmCard } from './ConfirmCard.tsx';
import { DraftCard } from './DraftCard.tsx';
import { ManifestProposalCard } from './ManifestProposalCard.tsx';
import { MessageWithMentions } from './MessageWithMentions.tsx';
import { PublishPlanCard } from './PublishPlanCard.tsx';
import { SourceLinks } from '../../annotations/components/SourceLinks.tsx';

interface AssistantChatItemProps {
  item: Item;
  models: AssistantModel[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  drafts: ReturnType<typeof useDraftActions>;
  onAnswerConfirm: (approved: boolean) => void;
  /**
   * The button of a manifest proposal: e.g. "Fill the form" beside the
   * manifest form. Default: "Review and create" in a new tab (from a project).
   */
  proposalAction?: { label: string; onClick: () => void };
  /** The open project, if any (publish plans show its drafts in the viewer). */
  projectId?: number;
  showDrafts?: () => boolean;
  /** Drafts of a publish plan were published. */
  onPublished?: () => void;
}

const NO_DRAFTS = () => false;

/** One entry of the conversation: message, step, draft, confirmation… */
export function AssistantChatItem({
  item,
  models,
  viewer,
  drafts,
  onAnswerConfirm,
  proposalAction,
  projectId,
  showDrafts = NO_DRAFTS,
  onPublished,
}: AssistantChatItemProps) {
  const { t } = useTranslation();
  switch (item.kind) {
    case 'user':
      return (
        <Box
          sx={{
            alignSelf: 'flex-end',
            bgcolor: 'action.selected',
            borderRadius: 2,
            px: 1.5,
            py: 1,
            maxWidth: '85%',
          }}
        >
          <MessageWithMentions text={item.text} viewer={viewer} />
        </Box>
      );
    case 'assistant':
      return <AssistantMarkdown text={item.text} />;
    case 'feedback':
      return <AnswerFeedback runId={item.runId} />;
    case 'run':
      return (
        <Typography
          variant="caption"
          color="text.secondary"
          data-testid="assistant-run-model"
        >
          {models.find((m) => m.id === item.model)?.label ?? item.model}
          {item.ownKey && ` · ${t('assistant.yourKey')}`}
        </Typography>
      );
    case 'step':
      return (
        <Typography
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
        <DraftCard
          draft={draft}
          state={item.state}
          viewer={viewer}
          editing={drafts.editingDraft === draft.annotationId}
          saving={drafts.savingDraft}
          onDecide={(accept) => drafts.decideDraft(draft, accept)}
          onStartEdit={() => drafts.setEditingDraft(draft.annotationId)}
          onCancelEdit={() => drafts.setEditingDraft(null)}
          onSave={(text, tags, accept) =>
            drafts.saveDraftEdit(draft, text, tags, accept)
          }
          onOpenEditor={() => {
            drafts.setEditingDraft(null);
            drafts.editDraft(draft);
          }}
        />
      );
    }
    case 'confirm':
      return (
        <ConfirmCard
          message={item.message}
          costUsd={item.costUsd}
          changes={item.changes}
          answer={item.answer}
          onAnswer={onAnswerConfirm}
        />
      );
    case 'saved':
      return (
        <Alert severity="success">
          {t('assistant.savedInMmu', { count: item.changes.length })}
        </Alert>
      );
    case 'manifest':
      return (
        <ManifestProposalCard
          diff={item.diff}
          applied={item.applied}
          action={
            proposalAction ??
            (item.diff.newCanvases?.length
              ? {
                  label: t('assistant.reviewAndCreate'),
                  onClick: () => {
                    // The Manifests page opens in a new tab with
                    // the proposal; this project stays open.
                    stashManifestProposal(item.diff);
                    window.open(
                      `${window.location.origin}/app/manifests`,
                      '_blank',
                    );
                  },
                }
              : undefined)
          }
        />
      );
    case 'publish_plan':
      return (
        <PublishPlanCard
          plan={item.plan}
          projectId={projectId}
          viewer={viewer}
          showDrafts={showDrafts}
          onPublished={onPublished}
        />
      );
    case 'error':
      return <Alert severity="error">{item.message}</Alert>;
    case 'citations':
      return (
        <SourceLinks
          title={t('assistant.citationsTitle')}
          sources={item.citations}
          testId="assistant-citations"
        />
      );
    default:
      return null;
  }
}
