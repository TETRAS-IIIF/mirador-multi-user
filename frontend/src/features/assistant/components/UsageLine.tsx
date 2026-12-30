import { Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { UsageStatus } from '../api.ts';
import { settingsTabPath } from '../../../routes/appPaths.ts';

/** Share of the credit used from which the line warns. */
const CREDIT_WARNING = 0.8;

/**
 * With a plan: the AI credit left. Without: "This month: 120,000 tokens, about
 * $1.40", with the quotas when set.
 */
export function UsageLine({ usage }: { usage: UsageStatus }) {
  const { t, i18n } = useTranslation();
  const number = (n: number) => n.toLocaleString(i18n.language);
  const { credit } = usage;
  const ownKey =
    usage.ownKey && usage.ownKey.tokensThisMonth > 0
      ? t('assistant.usageOwnKey', {
          tokens: number(usage.ownKey.tokensThisMonth),
          cost: usage.ownKey.costThisMonthUsd.toFixed(2),
        })
      : null;
  if (credit) {
    // With a plan, only the credit matters: what is left, and until when.
    const used = credit.monthUsd > 0 ? credit.usedUsd / credit.monthUsd : 1;
    const values = {
      left: credit.leftUsd.toFixed(2),
      month: credit.monthUsd.toFixed(2),
      date: new Date(credit.renewsAt).toLocaleDateString(i18n.language, {
        timeZone: 'UTC',
      }),
    };
    return (
      <Typography
        variant="caption"
        color={
          credit.leftUsd <= 0
            ? 'error'
            : used >= CREDIT_WARNING
              ? 'warning.main'
              : 'text.secondary'
        }
        sx={{ px: 1.5, pb: 1 }}
        data-testid="assistant-usage"
      >
        {credit.leftUsd <= 0
          ? t('assistant.creditUsed', values)
          : t(
              used >= CREDIT_WARNING
                ? 'assistant.creditLow'
                : 'assistant.creditLeft',
              values,
            )}
        {ownKey && ` · ${ownKey}`}
        {used >= CREDIT_WARNING && (
          <>
            {' '}
            <Link href={settingsTabPath('plan')} color="inherit">
              {t('requestError.seePlan')}
            </Link>
          </>
        )}
      </Typography>
    );
  }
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
  if (ownKey) parts.push(ownKey);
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
