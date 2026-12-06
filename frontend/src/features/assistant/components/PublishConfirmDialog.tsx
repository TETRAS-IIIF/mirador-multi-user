import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from '@mui/material';
import { useTranslation } from 'react-i18next';

interface PublishConfirmDialogProps {
  open: boolean;
  count: number;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asks before publishing drafts: everyone in the project will see them. */
export function PublishConfirmDialog({
  open,
  count,
  onCancel,
  onConfirm,
}: PublishConfirmDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      aria-labelledby="publish-confirm-title"
      data-testid="publish-confirm"
    >
      <DialogTitle id="publish-confirm-title">
        {t('batchPublish.confirmTitle', { count })}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>{t('batchPublish.confirmText')}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{t('batchPublish.cancel')}</Button>
        <Button variant="contained" onClick={onConfirm}>
          {t('batchPublish.publish', { count })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
