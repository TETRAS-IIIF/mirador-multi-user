import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from '@mui/material';
import { useTranslation } from 'react-i18next';

interface DiscardChangesDialogProps {
  open: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}

/** Asks before closing something that holds unsaved changes. */
export const DiscardChangesDialog = ({
  open,
  onKeepEditing,
  onDiscard,
}: DiscardChangesDialogProps) => {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onKeepEditing}
      aria-labelledby="discard-changes-title"
      sx={{ zIndex: 1400 }}
    >
      <DialogTitle id="discard-changes-title">
        {t('discardChangesTitle')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>{t('discardChangesText')}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onKeepEditing} autoFocus>
          {t('keepEditing')}
        </Button>
        <Button onClick={onDiscard} color="error">
          {t('discardChanges')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
