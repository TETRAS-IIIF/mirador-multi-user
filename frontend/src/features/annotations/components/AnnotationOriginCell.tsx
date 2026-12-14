import { Box, Chip, Tooltip } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import LinkIcon from '@mui/icons-material/Link';
import { useTranslation } from 'react-i18next';
import { uncertainty } from '../../assistant/uncertainty';
import { sourceLabel, sources } from '../sources';
import { Annotation } from '../types';

/**
 * Where an annotation comes from: a draft waiting for review, an assistant
 * annotation a person accepted (and maybe edited), or nothing for one
 * written by a person. Shows the assistant's uncertainty note and the web
 * pages it cites, if any.
 */
export const AnnotationOriginCell = ({ anno }: { anno: Annotation }) => {
  const { t } = useTranslation();
  const meta = anno.mmu;
  const cited = sources(anno as unknown as Record<string, unknown>);
  if (!meta && cited.length === 0) return null;

  const note = uncertainty(anno as unknown as Record<string, unknown>);
  const model = meta?.model ?? t('annotations.unknownModel');

  let chip = null;
  if (meta?.status === 'draft') {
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
  } else if (meta?.origin === 'ai') {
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
      {cited.length > 0 && (
        <Tooltip
          title={
            <>
              {t('annotations.sources.tooltip')}
              {cited.map((source) => (
                <div key={source.url}>{sourceLabel(source)}</div>
              ))}
            </>
          }
        >
          <LinkIcon
            color="action"
            fontSize="small"
            aria-label={t('annotations.sources.icon')}
            data-testid="sources-icon"
          />
        </Tooltip>
      )}
    </Box>
  );
};
