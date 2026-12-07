import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import { useTranslation } from 'react-i18next';
import { draftTags, draftText } from '../../assistant/draftContent';
import { uncertainty } from '../../assistant/uncertainty';
import { confidenceOf, needsCareful } from '../confidence';
import { provenanceLabel } from '../provenance';
import { DraftEditForm } from '../../assistant/components/DraftEditForm';
import type { ItemStatus, ReviewItem } from '../hooks/useReviewQueue';
import { type PreviewResolver, ReviewItemCrop } from './ReviewItemCrop';

interface ReviewQueueItemProps {
  item: ReviewItem;
  index: number;
  focused: boolean;
  selected: boolean;
  status?: ItemStatus;
  editing: boolean;
  saving: boolean;
  canEdit: boolean;
  resolvePreview: PreviewResolver;
  /** Label of the O button: show in the viewer, or open the project. */
  showLabel?: string;
  onFocus: () => void;
  onToggle: () => void;
  onAccept: () => void;
  onReject: () => void;
  onEdit: () => void;
  onShow?: () => void;
  onRetry: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (text: string, tags: string[], accept: boolean) => void;
  onAdvanced: () => void;
}

/** A button with its shortcut in the tooltip ("Accept (A)"). */
const KeyButton = ({
  label,
  shortcut,
  ...props
}: { label: string; shortcut: string } & Omit<
  React.ComponentProps<typeof Button>,
  'children'
>) => (
  <Tooltip title={`${label} (${shortcut})`} describeChild>
    <span>
      <Button {...props}>{label}</Button>
    </span>
  </Tooltip>
);

/**
 * One item of the review queue: the region, the text and tags, where it
 * comes from, and its actions. Kept small so labels (who checked it…) can
 * be added in one place.
 */
export function ReviewQueueItem({
  item,
  index,
  focused,
  selected,
  status,
  editing,
  saving,
  canEdit,
  resolvePreview,
  showLabel,
  onFocus,
  onToggle,
  onAccept,
  onReject,
  onEdit,
  onShow,
  onRetry,
  onCancelEdit,
  onSaveEdit,
  onAdvanced,
}: ReviewQueueItemProps) {
  const { t } = useTranslation();
  const note = uncertainty(item.content);
  const confidence = confidenceOf(item.content);
  // Rated by the assistant: its rating decides; else its note, if any.
  const careful = confidence ? needsCareful(confidence) : Boolean(note);
  const failed = status?.kind === 'failed' ? status : null;
  return (
    <Box
      data-index={index}
      data-testid="review-item"
      aria-current={focused}
      aria-selected={selected}
      onClick={onFocus}
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 1.5,
        border: 1,
        borderColor: failed
          ? 'error.main'
          : focused
            ? 'primary.main'
            : 'divider',
        borderRadius: 1,
        p: 1,
        outline: focused ? '1px solid' : 'none',
        outlineColor: 'primary.main',
        bgcolor: selected ? 'action.selected' : 'background.paper',
      }}
    >
      <Tooltip title={`${t('reviewQueue.select')} (X)`} describeChild>
        <Checkbox
          size="small"
          checked={selected}
          onChange={onToggle}
          onClick={(e) => e.stopPropagation()}
          slotProps={{ input: { 'aria-label': t('reviewQueue.select') } }}
          sx={{ p: 0.5 }}
        />
      </Tooltip>
      <ReviewItemCrop content={item.content} resolve={resolvePreview} />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Stack
          direction="row"
          spacing={0.5}
          useFlexGap
          sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}
        >
          {item.fromAssistant && (
            <Chip
              size="small"
              color="info"
              variant="outlined"
              icon={<AutoAwesomeIcon />}
              label={
                (item.provenance &&
                  provenanceLabel(item.provenance, item.content, t)) ||
                t('reviewQueue.aiLabel')
              }
              data-testid="review-ai-label"
            />
          )}
          {careful && (
            <Tooltip title={note ?? t('reviewQueue.checkCarefullyHint')}>
              <Chip
                size="small"
                color="warning"
                variant={confidence === 'medium' ? 'outlined' : 'filled'}
                label={t('reviewQueue.checkCarefully')}
                data-testid="review-uncertain"
                data-confidence={confidence ?? undefined}
              />
            </Tooltip>
          )}
          {confidence === 'high' && (
            <Tooltip title={t('reviewQueue.looksConfidentHint')}>
              <Chip
                size="small"
                color="success"
                variant="outlined"
                label={t('reviewQueue.looksConfident')}
                data-testid="review-confident"
              />
            </Tooltip>
          )}
        </Stack>
        {editing ? (
          <Box onClick={(e) => e.stopPropagation()}>
            <DraftEditForm
              content={item.content}
              busy={saving}
              onCancel={onCancelEdit}
              onSave={onSaveEdit}
              onOpenEditor={onAdvanced}
              openEditorLabel={t('reviewQueue.advanced')}
            />
          </Box>
        ) : (
          <>
            <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap' }}>
              {draftText(item.content) || t('reviewQueue.noText')}
            </Typography>
            {note && (
              <Typography variant="caption" color="warning.main" component="p">
                {note}
              </Typography>
            )}
            <Stack
              direction="row"
              spacing={0.5}
              useFlexGap
              sx={{ alignItems: 'center', flexWrap: 'wrap', mt: 0.5 }}
            >
              {draftTags(item.content).map((value) => (
                <Chip key={value} size="small" label={value} />
              ))}
              {item.context && (
                <Typography variant="caption" color="text.secondary">
                  {item.context}
                </Typography>
              )}
            </Stack>
          </>
        )}
        {failed && (
          <Alert
            severity="error"
            sx={{ mt: 1 }}
            data-testid="review-item-failed"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  onRetry();
                }}
              >
                {t('reviewQueue.retry')}
              </Button>
            }
          >
            {t(
              failed.action === 'accept'
                ? 'reviewQueue.acceptFailed'
                : 'reviewQueue.rejectFailed',
            )}
          </Alert>
        )}
        {!editing && (
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: 'wrap', mt: 1 }}
            onClick={(e) => e.stopPropagation()}
          >
            {canEdit && (
              <>
                <KeyButton
                  label={t('assistant.accept')}
                  shortcut="A"
                  variant="contained"
                  color="success"
                  startIcon={<CheckIcon />}
                  onClick={onAccept}
                />
                <KeyButton
                  label={t('reviewQueue.edit')}
                  shortcut="E"
                  variant="outlined"
                  startIcon={<EditIcon />}
                  onClick={onEdit}
                />
                <KeyButton
                  label={t('assistant.reject')}
                  shortcut="R"
                  variant="outlined"
                  color="error"
                  startIcon={<CloseIcon />}
                  onClick={onReject}
                />
              </>
            )}
            {onShow && (
              <KeyButton
                label={showLabel ?? t('reviewQueue.show')}
                shortcut="O"
                startIcon={<CenterFocusStrongIcon />}
                onClick={onShow}
              />
            )}
          </Stack>
        )}
      </Box>
    </Box>
  );
}
