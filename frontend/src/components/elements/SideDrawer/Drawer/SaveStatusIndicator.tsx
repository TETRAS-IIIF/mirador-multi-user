import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import CloudDoneOutlinedIcon from '@mui/icons-material/CloudDoneOutlined';
import CloudSyncOutlinedIcon from '@mui/icons-material/CloudSyncOutlined';
import CloudQueueOutlinedIcon from '@mui/icons-material/CloudQueueOutlined';
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SaveStatusDisplay } from '../../../../features/projects/hooks/useProjectSaveStatus.ts';
import { formatSavedAgo } from '../../../../features/projects/utils/formatSavedAgo.ts';

interface SaveStatusIndicatorProps {
  status: SaveStatusDisplay;
  lastSavedAt: number | null;
  onRetry: () => void;
  /** The drawer is expanded: show the text, not only the icon. */
  open: boolean;
}

const ICONS: Record<SaveStatusDisplay, typeof CloudDoneOutlinedIcon> = {
  saved: CloudDoneOutlinedIcon,
  saving: CloudSyncOutlinedIcon,
  dirty: CloudQueueOutlinedIcon,
  error: CloudOffOutlinedIcon,
  readOnly: VisibilityOutlinedIcon,
};

export function SaveStatusIndicator({
  status,
  lastSavedAt,
  onRetry,
  open,
}: SaveStatusIndicatorProps) {
  const { t, i18n } = useTranslation();
  const [now, setNow] = useState(() => Date.now());

  // Keeps "… ago" current.
  useEffect(() => {
    if (lastSavedAt === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, [lastSavedAt]);

  const labels: Record<SaveStatusDisplay, string> = {
    saved: t('saveStatusSaved'),
    saving: t('saveStatusSaving'),
    dirty: t('saveStatusDirty'),
    error: t('saveStatusError'),
    readOnly: t('saveStatusReadOnly'),
  };
  const label =
    status === 'saved' && lastSavedAt !== null
      ? `${labels.saved} · ${formatSavedAgo(lastSavedAt, now, i18n.language)}`
      : labels[status];
  const Icon = ICONS[status];
  const color = status === 'error' ? 'error' : 'text.secondary';

  return (
    <Box
      role="status"
      aria-live="polite"
      data-testid="save-status"
      data-status={status}
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: open ? 'flex-start' : 'center',
        gap: 1,
        px: open ? 2.5 : 0,
        py: 0.5,
        minHeight: 32,
        color,
      }}
    >
      {open ? (
        <>
          <Icon fontSize="small" aria-hidden />
          <Typography
            variant="caption"
            sx={{ flex: 1, minWidth: 0, color, overflowWrap: 'anywhere' }}
          >
            {label}
          </Typography>
          {status === 'error' && (
            <Button size="small" color="error" onClick={onRetry}>
              {t('saveStatusRetry')}
            </Button>
          )}
        </>
      ) : (
        <Tooltip title={label} placement="right">
          {status === 'error' ? (
            <IconButton
              size="small"
              color="error"
              onClick={onRetry}
              aria-label={`${label} · ${t('saveStatusRetry')}`}
            >
              <Icon fontSize="small" />
            </IconButton>
          ) : (
            <Icon fontSize="small" aria-label={label} />
          )}
        </Tooltip>
      )}
    </Box>
  );
}
