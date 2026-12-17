import { MouseEvent, useState } from 'react';
import {
  Button,
  IconButton,
  Popover,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import BlockIcon from '@mui/icons-material/Block';
import BrokenImageIcon from '@mui/icons-material/BrokenImage';
import { useTranslation } from 'react-i18next';
import { LinkResource, useCheckLinkNow, useLinkProblems } from '../api.ts';
import { isBrowserBlocked, linkProblemText } from '../linkProblemText.ts';

interface LinkCheckBadgeProps {
  resource: LinkResource;
  id: number;
}

/**
 * Warning shown on a manifest or media card when its link is broken. Opens
 * the reason, since when, and a button to check again.
 */
export const LinkCheckBadge = ({ resource, id }: LinkCheckBadgeProps) => {
  const { t, i18n } = useTranslation();
  const { data } = useLinkProblems();
  const checkNow = useCheckLinkNow();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const summary =
    resource === 'manifest' ? data?.manifests?.[id] : data?.media?.[id];
  if (!summary || summary.status !== 'broken') return null;

  const when = (date: string | null) =>
    date
      ? new Date(date).toLocaleString(i18n.language, {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '—';
  const Icon =
    summary.problem === 'media_unavailable'
      ? BrokenImageIcon
      : isBrowserBlocked(summary.problem)
        ? BlockIcon
        : LinkOffIcon;
  const label = isBrowserBlocked(summary.problem)
    ? t('linkCheck.badgeBlocked')
    : t('linkCheck.badgeBroken');

  return (
    <>
      <Tooltip title={label}>
        <IconButton
          size="small"
          color="warning"
          aria-label={label}
          onClick={(event: MouseEvent<HTMLElement>) =>
            setAnchor(event.currentTarget)
          }
        >
          <Icon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Stack spacing={1} sx={{ p: 2, maxWidth: 380 }}>
          <Typography variant="subtitle2">{label}</Typography>
          <Typography variant="body2">{linkProblemText(t, summary)}</Typography>
          {isBrowserBlocked(summary.problem) && (
            <Typography variant="body2" color="text.secondary">
              {t('linkCheck.corsAdvice')}
            </Typography>
          )}
          <Typography variant="caption" color="text.secondary">
            {t('linkCheck.brokenSince', { date: when(summary.brokenSince) })}
            <br />
            {t('linkCheck.lastChecked', { date: when(summary.lastCheckedAt) })}
          </Typography>
          {summary.problem !== 'media_unavailable' && (
            <Button
              size="small"
              variant="outlined"
              disabled={checkNow.isPending}
              onClick={() => checkNow.mutate({ resource, id })}
              sx={{ alignSelf: 'flex-start' }}
            >
              {checkNow.isPending
                ? t('linkCheck.checking')
                : t('linkCheck.checkAgain')}
            </Button>
          )}
          {checkNow.isError && (
            <Typography variant="caption" color="error">
              {t('linkCheck.checkFailed')}
            </Typography>
          )}
          {checkNow.data?.status === 'ok' && (
            <Typography variant="caption" color="success.main">
              {t('linkCheck.worksAgain')}
            </Typography>
          )}
        </Stack>
      </Popover>
    </>
  );
};
