import Chip from '@mui/material/Chip';

/** Marks a part of a form filled in by the assistant, not reviewed yet. */
export const DraftChip = ({ t }: { t: (key: string) => string }) => (
  <Chip
    size="small"
    color="warning"
    variant="outlined"
    label={t('assistant.draft')}
    title={t('assistant.filledByAssistant')}
    data-testid="assistant-draft-chip"
  />
);
