import { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  TextField,
} from '@mui/material';
import OutlinedFlagIcon from '@mui/icons-material/OutlinedFlag';
import { useTranslation } from 'react-i18next';
import {
  REPORT_MESSAGE_MAX_LENGTH,
  REPORT_REASONS,
  ReportOutcome,
  ReportReason,
  reportSnapshot,
} from '../api/moderation.ts';

interface Props {
  /** The published snapshot's hash. */
  hash: string;
  /** Smaller button, for cards. */
  compact?: boolean;
}

/**
 * "Report" on a published snapshot: no account needed. The report goes to
 * the admins' Moderation tab.
 */
export const ReportSnapshotButton = ({ hash, compact = false }: Props) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<ReportOutcome | null>(null);

  const close = () => {
    setOpen(false);
    // Ready for another report once closed, unless it was just sent.
    if (outcome !== 'sent') setOutcome(null);
  };

  const send = async () => {
    if (!reason) return;
    setSending(true);
    setOutcome(await reportSnapshot(hash, reason, message));
    setSending(false);
  };

  const sent = outcome === 'sent';

  return (
    <>
      <Button
        size="small"
        variant={compact ? 'text' : 'contained'}
        color="inherit"
        startIcon={<OutlinedFlagIcon />}
        onClick={() => setOpen(true)}
      >
        {t('moderation_report')}
      </Button>
      <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
        <DialogTitle>{t('moderation_report_title')}</DialogTitle>
        <DialogContent>
          {outcome && (
            <Alert
              severity={sent ? 'success' : 'error'}
              role="status"
              sx={{ mb: 2 }}
            >
              {t(`moderation_report_${outcome}`)}
            </Alert>
          )}
          {!sent && (
            <>
              <FormControl sx={{ mb: 2 }}>
                <FormLabel id={`report-reason-${hash}`}>
                  {t('moderation_report_reason')}
                </FormLabel>
                <RadioGroup
                  aria-labelledby={`report-reason-${hash}`}
                  value={reason}
                  onChange={(event) =>
                    setReason(event.target.value as ReportReason)
                  }
                >
                  {REPORT_REASONS.map((id) => (
                    <FormControlLabel
                      key={id}
                      value={id}
                      control={<Radio />}
                      label={t(`moderation_reason_${id}`)}
                    />
                  ))}
                </RadioGroup>
              </FormControl>
              <TextField
                label={t('moderation_report_message')}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                multiline
                minRows={3}
                fullWidth
                slotProps={{
                  htmlInput: { maxLength: REPORT_MESSAGE_MAX_LENGTH },
                }}
                helperText={`${message.length}/${REPORT_MESSAGE_MAX_LENGTH}`}
              />
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>
            {sent ? t('moderation_close') : t('moderation_cancel')}
          </Button>
          {!sent && (
            <Button
              variant="contained"
              onClick={send}
              disabled={!reason}
              loading={sending}
            >
              {t('moderation_report_send')}
            </Button>
          )}
        </DialogActions>
      </Dialog>
    </>
  );
};
