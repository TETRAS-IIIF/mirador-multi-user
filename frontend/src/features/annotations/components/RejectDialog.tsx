import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  REJECTION_REASONS,
  RejectionReason,
} from '../../mirador/api/annotationApi';

interface RejectDialogProps {
  open: boolean;
  count: number;
  busy?: boolean;
  onClose: () => void;
  onReject: (rejection: { reason?: RejectionReason; comment?: string }) => void;
}

/**
 * Rejecting drafts: what was wrong (optional, keys 1–6), a comment, and
 * Enter to reject. The reason feeds the quality figures per model.
 */
export const RejectDialog = ({
  open,
  count,
  busy = false,
  onClose,
  onReject,
}: RejectDialogProps) => {
  const { t } = useTranslation();
  const [reason, setReason] = useState<RejectionReason | ''>('');
  const [comment, setComment] = useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setComment('');
    }
  }, [open]);

  const submit = () =>
    onReject({ reason: reason || undefined, comment: comment || undefined });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xs"
      fullWidth
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        // Digits typed in the comment stay in the comment.
        const typing =
          target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' &&
            (target as HTMLInputElement).type === 'text');
        if (!typing && /^[1-6]$/.test(e.key)) {
          e.preventDefault();
          setReason(REJECTION_REASONS[Number(e.key) - 1]);
        } else if (e.key === 'Enter' && !e.shiftKey && !busy) {
          e.preventDefault();
          submit();
        }
      }}
    >
      <DialogTitle>
        {t('annotations.review.rejectConfirmTitle', { count })}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" gutterBottom>
          {t('annotations.reject.question')}
        </Typography>
        <RadioGroup
          value={reason}
          onChange={(e) => setReason(e.target.value as RejectionReason)}
        >
          {REJECTION_REASONS.map((value, i) => (
            <FormControlLabel
              key={value}
              value={value}
              control={<Radio size="small" />}
              label={
                <Box component="span">
                  <Box
                    component="kbd"
                    sx={{ fontFamily: 'monospace', mr: 1, opacity: 0.6 }}
                  >
                    {i + 1}
                  </Box>
                  {t(`annotations.reject.reasons.${value}`)}
                </Box>
              }
            />
          ))}
        </RadioGroup>
        <TextField
          label={t('annotations.reject.comment')}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          size="small"
          fullWidth
          multiline
          maxRows={4}
          slotProps={{ htmlInput: { maxLength: 500 } }}
          sx={{ mt: 1 }}
        />
        <Typography
          variant="caption"
          color="text.secondary"
          component="p"
          sx={{ mt: 1 }}
        >
          {t('annotations.review.rejectConfirmText')}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('annotations.cancel')}</Button>
        <Button
          color="error"
          variant="contained"
          disabled={busy}
          onClick={submit}
        >
          {t('annotations.review.rejectCount', { count })}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
