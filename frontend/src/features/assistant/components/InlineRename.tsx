import { type ReactNode, useRef, useState } from 'react';
import { Box, IconButton, TextField, Tooltip } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import { toastError } from '../../../utils/toastError.tsx';
import { useTranslation } from 'react-i18next';

interface InlineRenameProps {
  /** What is shown when not editing. */
  children: ReactNode;
  /** The name the field starts with. */
  value: string;
  /** Saves the trimmed name; throws to keep the field open. */
  onSave: (title: string) => Promise<unknown>;
  /** An empty name is sent (it clears the name) instead of cancelling. */
  allowEmpty?: boolean;
}

const TITLE_MAX_LENGTH = 200;

/** A name with a pencil: Enter saves, Esc (or leaving the field) cancels. */
export function InlineRename({
  children,
  value,
  onSave,
  allowEmpty = false,
}: InlineRenameProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Disabling the field while saving blurs it: that must not cancel.
  const savingRef = useRef(false);

  const save = async () => {
    if (draft === null) return;
    const title = draft.trim();
    if (title === value.trim() || (!title && !allowEmpty)) {
      setDraft(null);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await onSave(title);
      setDraft(null);
    } catch (error) {
      console.error(error);
      // The new name stays in the field: Retry saves it again.
      toastError(t, {
        what: t('batch.renameFailed'),
        error,
        inputKept: true,
        retry: save,
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (draft !== null) {
    return (
      <TextField
        size="small"
        autoFocus
        fullWidth
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Keep Mirador's and the dialogs' shortcuts out of the field.
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(null);
          }
        }}
        onBlur={() => {
          if (!savingRef.current) setDraft(null);
        }}
        slotProps={{
          htmlInput: {
            maxLength: TITLE_MAX_LENGTH,
            'aria-label': t('batch.renameLabel'),
          },
        }}
        sx={{ flexGrow: 1, minWidth: 0 }}
      />
    );
  }
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        minWidth: 0,
        flexGrow: 1,
      }}
    >
      {children}
      <Tooltip title={t('batch.rename')}>
        <IconButton
          size="small"
          aria-label={t('batch.rename')}
          onClick={() => setDraft(value)}
        >
          <EditIcon fontSize="inherit" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}
