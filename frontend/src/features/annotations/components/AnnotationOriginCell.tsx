import { Box, Chip, Tooltip } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useTranslation } from 'react-i18next';
import { uncertainty } from '../../assistant/uncertainty';
import { Annotation } from '../types';

/**
 * Where an annotation comes from: a draft waiting for review, an assistant
 * annotation a person accepted (and maybe edited), or nothing for one
 * written by a person. Shows the assistant's uncertainty note, if any.
 */
export const AnnotationOriginCell = ({ anno }: { anno: Annotation }) => {
  const { t } = useTranslation();
  const meta = anno.mmu;
  if (!meta) return null;

  const note = uncertainty(anno as unknown as Record<string, unknown>);
  const model = meta.model ?? t('annotations.unknownModel');

  let chip = null;
  if (meta.status === 'draft') {
    chip = (
      <Tooltip title={t('annotations.draftTooltip', { model })}>
        <Chip
          label={t('annotations.statusDraft')}
          color="warning"
          size="small"
          data-testid="origin-chip"
        />
      </Tooltip>
    );
  } else if (meta.origin === 'ai') {
    chip = (
      <Tooltip
        title={t(
          meta.editedByHuman
            ? 'annotations.aiEditedTooltip'
            : 'annotations.aiAcceptedTooltip',
          { model },
        )}
      >
        <Chip
          label={t(
            meta.editedByHuman
              ? 'annotations.aiEdited'
              : 'annotations.aiAccepted',
          )}
          color="info"
          variant="outlined"
          size="small"
          data-testid="origin-chip"
        />
      </Tooltip>
    );
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      {chip}
      {note && (
        <Tooltip title={t('annotations.uncertainTooltip', { note })}>
          <WarningAmberIcon
            color="warning"
            fontSize="small"
            aria-label={t('annotations.uncertain')}
            data-testid="uncertain-icon"
          />
        </Tooltip>
      )}
    </Box>
  );
};
