import { Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { UsageStatus } from '../api.ts';

/** "This month: 120,000 tokens, about $1.40", with the quotas when set. */
export function UsageLine({ usage }: { usage: UsageStatus }) {
  const { t, i18n } = useTranslation();
  const number = (n: number) => n.toLocaleString(i18n.language);
  const parts = [
    t('assistant.usageMonth', {
      tokens: number(usage.tokensThisMonth),
      cost: usage.costThisMonthUsd.toFixed(2),
    }),
  ];
  if (usage.limits.tokensPerMonth > 0) {
    parts.push(
      t('assistant.usageTokenQuota', {
        limit: number(usage.limits.tokensPerMonth),
      }),
    );
  }
  if (usage.limits.requestsPerDay > 0) {
    parts.push(
      t('assistant.usageRequestQuota', {
        used: usage.requestsToday,
        limit: usage.limits.requestsPerDay,
      }),
    );
  }
  if (usage.ownKey && usage.ownKey.tokensThisMonth > 0) {
    parts.push(
      t('assistant.usageOwnKey', {
        tokens: number(usage.ownKey.tokensThisMonth),
        cost: usage.ownKey.costThisMonthUsd.toFixed(2),
      }),
    );
  }
  return (
    <Typography
      variant="caption"
      color={usage.blockedReason ? 'error' : 'text.secondary'}
      sx={{ px: 1.5, pb: 1 }}
      data-testid="assistant-usage"
    >
      {parts.join(' · ')}
      {usage.blockedReason ? ` · ${usage.blockedReason}` : ''}
    </Typography>
  );
}
