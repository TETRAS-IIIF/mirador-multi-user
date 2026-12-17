import { FormEvent, useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
} from '@mui/material';
import { useTranslation } from 'react-i18next';

interface DeleteSnapshotDialogProps {
  /** Title of the snapshot to delete; the dialog is open when set. */
  title: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asks before deleting a snapshot: its link and embed code stop working. */
export const DeleteSnapshotDialog = ({
  title,
  onCancel,
  onConfirm,
}: DeleteSnapshotDialogProps) => {
  const { t } = useTranslation();
  // Keeps the title on screen while the dialog fades out.
  const [shown, setShown] = useState(title);
  if (title !== null && title !== shown) setShown(title);
  return (
    <Dialog
      open={title !== null}
      onClose={onCancel}
      maxWidth="xs"
      fullWidth
      aria-labelledby="delete-snapshot-title"
      aria-describedby="delete-snapshot-text"
      data-testid="delete-snapshot-dialog"
    >
      <DialogTitle id="delete-snapshot-title">
        {t('snapshotTab.deleteConfirmTitle')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText
          sx={{ fontWeight: 'bold', overflowWrap: 'anywhere', mb: 1 }}
        >
          “{shown}”
        </DialogContentText>
        <DialogContentText id="delete-snapshot-text">
          {t('snapshotTab.deleteConfirmText')}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} autoFocus>
          {t('cancel')}
        </Button>
        <Button onClick={onConfirm} color="error" variant="contained">
          {t('snapshotTab.deleteConfirm')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

interface RenameSnapshotDialogProps {
  /** Current title; the dialog is open when set. */
  title: string | null;
  onCancel: () => void;
  /** Resolves to true when renamed: the dialog then closes. */
  onRename: (title: string) => Promise<boolean>;
}

/** Renames a snapshot. Only the title changes, not the content. */
export const RenameSnapshotDialog = ({
  title,
  onCancel,
  onRename,
}: RenameSnapshotDialogProps) => {
  const { t } = useTranslation();
  const [value, setValue] = useState(title ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (title !== null) setValue(title);
  }, [title]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim() || busy) return;
    setBusy(true);
    try {
      await onRename(value.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={title !== null}
      onClose={onCancel}
      maxWidth="xs"
      fullWidth
      aria-labelledby="rename-snapshot-title"
    >
      <form onSubmit={submit}>
        <DialogTitle id="rename-snapshot-title">
          {t('snapshotTab.renameTitle')}
        </DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label={t('title')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 255 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onCancel}>{t('cancel')}</Button>
          <Button
            type="submit"
            variant="contained"
            disabled={busy || !value.trim()}
          >
            {t('snapshotTab.rename')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

interface RepublishSnapshotDialogProps {
  /** Title of the snapshot to update; the dialog is open when set. */
  title: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Asks before replacing a snapshot's content with the project as it is now:
 * the link stays, visitors see the new version.
 */
export const RepublishSnapshotDialog = ({
  title,
  onCancel,
  onConfirm,
}: RepublishSnapshotDialogProps) => {
  const { t } = useTranslation();
  // Keeps the title on screen while the dialog fades out.
  const [shown, setShown] = useState(title);
  if (title !== null && title !== shown) setShown(title);
  return (
    <Dialog
      open={title !== null}
      onClose={onCancel}
      maxWidth="xs"
      fullWidth
      aria-labelledby="republish-snapshot-title"
      aria-describedby="republish-snapshot-text"
      data-testid="republish-snapshot-dialog"
    >
      <DialogTitle id="republish-snapshot-title">
        {t('snapshotTab.republishTitle')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText
          sx={{ fontWeight: 'bold', overflowWrap: 'anywhere', mb: 1 }}
        >
          “{shown}”
        </DialogContentText>
        <DialogContentText id="republish-snapshot-text">
          {t('snapshotTab.republishText')}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} autoFocus>
          {t('cancel')}
        </Button>
        <Button onClick={onConfirm} variant="contained">
          {t('snapshotTab.republishConfirm')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
