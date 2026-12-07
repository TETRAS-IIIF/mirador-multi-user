import {
  Button,
  ButtonBase,
  Chip,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { DraftEvent, DraftState } from '../chatItems.ts';
import { draftTags, draftText } from '../draftContent.ts';
import { uncertainty } from '../uncertainty.ts';
import { showAnnotation } from '../viewerBridge.ts';
import { DraftEditForm } from './DraftEditForm.tsx';

interface DraftCardProps {
  draft: DraftEvent;
  state: DraftState;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  /** The card shows the edit form. */
  editing: boolean;
  saving: boolean;
  onDecide: (accept: boolean) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSave: (text: string, tags: string[], accept: boolean) => void;
  onOpenEditor: () => void;
}

function Crop({ url }: { url: string }) {
  return (
    <img
      src={url}
      alt=""
      style={{
        maxWidth: '100%',
        maxHeight: 160,
        objectFit: 'contain',
      }}
    />
  );
}

/** A draft annotation written by the assistant: show, accept, reject, edit. */
export function DraftCard({
  draft,
  state,
  viewer,
  editing,
  saving,
  onDecide,
  onStartEdit,
  onCancelEdit,
  onSave,
  onOpenEditor,
}: DraftCardProps) {
  const { t } = useTranslation();
  return (
    <Paper variant="outlined" sx={{ p: 1 }} data-testid="draft-card">
      <Stack spacing={1}>
        {editing && state === 'pending' ? (
          <>
            {draft.cropUrl && <Crop url={draft.cropUrl} />}
            <DraftEditForm
              content={draft.annotation}
              busy={saving}
              onCancel={onCancelEdit}
              onSave={onSave}
              onOpenEditor={onOpenEditor}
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
              {draft.cropUrl && <Crop url={draft.cropUrl} />}
              <Typography variant="body2">
                {draftText(draft.annotation)}
              </Typography>
            </ButtonBase>
            <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap' }}>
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
            {state === 'pending' ? (
              <Stack
                direction="row"
                spacing={1}
                sx={{ justifyContent: 'flex-end' }}
              >
                {/* The review views' order: Accept, Edit, Reject. */}
                <Button
                  size="small"
                  variant="contained"
                  onClick={() => onDecide(true)}
                >
                  {t('assistant.accept')}
                </Button>
                <Button size="small" onClick={onStartEdit}>
                  {t('assistant.edit')}
                </Button>
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => onDecide(false)}
                >
                  {t('assistant.reject')}
                </Button>
              </Stack>
            ) : (
              <Typography variant="caption" color="text.secondary">
                {state === 'accepted'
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
