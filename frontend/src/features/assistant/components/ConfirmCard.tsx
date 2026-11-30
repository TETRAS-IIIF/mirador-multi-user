import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { FieldChange } from '../api.ts';

interface ConfirmCardProps {
  message: string;
  /** Rough cost (draft confirmations). */
  costUsd?: number;
  /** What a manifest save will write. */
  changes?: FieldChange[];
  /** The user's answer, once given. */
  answer?: boolean;
  onAnswer: (approved: boolean) => void;
}

/** The assistant asks before writing: drafts, or a manifest save. */
export function ConfirmCard({
  message,
  costUsd,
  changes,
  answer,
  onAnswer,
}: ConfirmCardProps) {
  const { t } = useTranslation();
  return (
    <Alert
      severity={changes?.length ? 'warning' : 'info'}
      data-testid="assistant-confirm"
      sx={{ '& .MuiAlert-message': { width: '100%' } }}
    >
      <Typography variant="body2">
        {message}
        {!changes?.length && costUsd !== undefined && (
          <> {t('assistant.estimate', { cost: costUsd.toFixed(2) })}</>
        )}
      </Typography>
      {changes && changes.length > 0 && (
        <Stack spacing={0.75} sx={{ mt: 1 }} data-testid="assistant-changes">
          {changes.map((change) => (
            <Box key={change.field}>
              <Typography variant="caption" color="text.secondary">
                {change.field}
              </Typography>
              {change.before && (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{
                    textDecoration: 'line-through',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {change.before}
                </Typography>
              )}
              <Typography
                variant="body2"
                sx={{
                  whiteSpace: 'pre-wrap',
                  fontStyle: change.after === null ? 'italic' : undefined,
                }}
              >
                {change.after ?? t('assistant.removedValue')}
              </Typography>
            </Box>
          ))}
        </Stack>
      )}
      <Stack
        direction="row"
        spacing={1}
        sx={{ mt: 1, justifyContent: 'flex-end' }}
      >
        {answer === undefined ? (
          <>
            <Button
              size="small"
              color="inherit"
              onClick={() => onAnswer(false)}
            >
              {t('assistant.no')}
            </Button>
            <Button
              size="small"
              variant="contained"
              onClick={() => onAnswer(true)}
            >
              {changes?.length
                ? t('assistant.saveChanges')
                : t('assistant.yes')}
            </Button>
          </>
        ) : (
          <Typography variant="caption" color="text.secondary">
            {answer ? t('assistant.approved') : t('assistant.declined')}
          </Typography>
        )}
      </Stack>
    </Alert>
  );
}
