import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useTranslation } from 'react-i18next';

interface ConfirmBulkDeleteDialogProps {
  open: boolean;
  /** Annotations that will be deleted (in projects the user can edit). */
  count: number;
  /** Projects they belong to. */
  projectCount: number;
  /** Selected annotations kept because the user can only read their project. */
  readOnlyCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asks before deleting the selected annotations (Undo stays offered after). */
export const ConfirmBulkDeleteDialog = ({
  open,
  count,
  projectCount,
  readOnlyCount,
  onCancel,
  onConfirm,
}: ConfirmBulkDeleteDialogProps) => {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      maxWidth="xs"
      fullWidth
      aria-labelledby="confirm-bulk-delete-title"
      data-testid="confirm-bulk-delete"
    >
      <DialogTitle
        id="confirm-bulk-delete-title"
        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
      >
        <WarningAmberIcon color="error" />
        {t('annotations.confirmDelete.title', { count })}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2">
          {t('annotations.confirmDelete.projects', { count: projectCount })}{' '}
          <strong>{t('annotations.confirmDelete.warning')}</strong>
        </Typography>
        {readOnlyCount > 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {t('annotations.confirmDelete.readOnly', { count: readOnlyCount })}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} autoFocus>
          {t('annotations.confirmDelete.cancel')}
        </Button>
        <Button
          onClick={onConfirm}
          color="error"
          variant="contained"
          disabled={count === 0}
        >
          {t('annotations.confirmDelete.confirm', { count })}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
