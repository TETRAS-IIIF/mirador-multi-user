import { useState } from 'react';
import { Alert, Box, Button, Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { hasRichFormatting } from '../../assistant/draftEdit';

interface DescriptionEditorProps {
  /** The description as stored (HTML) and as edited (plain text). */
  initial: { html: string; text: string };
  busy?: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
}

/**
 * The description of an annotation as plain text, edited in the preview
 * panel. Ctrl+Enter saves, Esc cancels.
 */
export const DescriptionEditor = ({
  initial,
  busy = false,
  onSave,
  onCancel,
}: DescriptionEditorProps) => {
  const { t } = useTranslation();
  const [text, setText] = useState(initial.text);
  const changed = text.trim() !== initial.text.trim();
  const canSave = !busy && changed && text.trim() !== '';

  const save = () => {
    if (canSave) onSave(text);
  };

  return (
    <Stack spacing={1} data-testid="description-editor">
      {hasRichFormatting(initial.html) && (
        <Alert severity="info" sx={{ py: 0 }}>
          {t('annotations.descriptionEdit.formatting')}
        </Alert>
      )}
      <TextField
        label={t('annotations.descriptionEdit.label')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        multiline
        minRows={3}
        maxRows={14}
        size="small"
        autoFocus
        disabled={busy}
        fullWidth
      />
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
        <Button size="small" onClick={onCancel} disabled={busy}>
          {t('annotations.cancel')} (Esc)
        </Button>
        <Button
          size="small"
          variant="contained"
          onClick={save}
          disabled={!canSave}
        >
          {t('annotations.save')} (Ctrl+Enter)
        </Button>
      </Box>
    </Stack>
  );
};
