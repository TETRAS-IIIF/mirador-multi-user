import { Button, Chip, Paper, Stack, Typography } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { useTranslation } from 'react-i18next';
import { usePanelWindow } from '../../../components/elements/RightSideBar/panelWindow.ts';

interface AssistantSuggestionProps {
  suggested: string;
  /** Present only when the field has a value. */
  current?: string;
  onAccept?: () => void;
  onReject?: () => void;
  /** Copy instead of accept (fields the form cannot fill). */
  copyOnly?: boolean;
  label?: string;
  /** Text of the accept button ("Accept" by default). */
  acceptLabel?: string;
  /** Text of the reject button ("Reject" by default). */
  rejectLabel?: string;
}

/** A value suggested by the assistant, under the field it is for. */
export function AssistantSuggestion({
  suggested,
  current,
  onAccept,
  onReject,
  copyOnly,
  label,
  acceptLabel,
  rejectLabel,
}: AssistantSuggestionProps) {
  const { t } = useTranslation();
  // In a window of its own, the clipboard needs that (focused) window.
  const panelWindow = usePanelWindow();
  return (
    <Paper
      variant="outlined"
      data-testid="assistant-suggestion"
      sx={{ p: 1, mt: 0.5, width: '100%', borderColor: 'warning.main' }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <AutoAwesomeIcon fontSize="small" color="action" />
        {/* The chip already says "Suggested by AI": no default caption. */}
        {label && (
          <Typography variant="caption" color="text.secondary">
            {label}
          </Typography>
        )}
        <Chip
          size="small"
          color="warning"
          variant="outlined"
          label={t('assistant.draft')}
        />
        {/* The review views' order: Accept, then Reject. */}
        <Stack direction="row" spacing={1} sx={{ ml: 'auto !important' }}>
          {copyOnly ? (
            <Button
              size="small"
              onClick={() =>
                panelWindow.navigator.clipboard?.writeText(suggested)
              }
            >
              {t('assistant.copy')}
            </Button>
          ) : (
            onAccept && (
              <Button size="small" variant="contained" onClick={onAccept}>
                {acceptLabel ?? t('assistant.accept')}
              </Button>
            )
          )}
          {onReject && (
            <Button size="small" color="inherit" onClick={onReject}>
              {rejectLabel ?? t('assistant.reject')}
            </Button>
          )}
        </Stack>
      </Stack>
      {current && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ textDecoration: 'line-through' }}
        >
          {current}
        </Typography>
      )}
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
        {suggested}
      </Typography>
    </Paper>
  );
}
