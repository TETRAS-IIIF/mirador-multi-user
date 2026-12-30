import { ReactNode } from 'react';
import {
  Box,
  Button,
  LinearProgress,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAdminSettings } from '../../utils/customHooks/useAdminSettings.ts';
import { getSettingValue, SettingKeys } from '../../utils/utils.ts';
import { isAssistantEnabled } from '../assistant/api.ts';
import { useMyUsage } from '../assistant/useMyUsage.ts';
import { UsageLine } from '../assistant/components/UsageLine.tsx';
import { SettingsCard } from './SettingsCard.tsx';
import { getMyUsage } from './api/usage.ts';
import { formatBytes } from './formatBytes.ts';

const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

/** One figure, with a bar when the plan sets a limit. */
const UsageRow = ({
  label,
  value,
  used,
  limit,
  shownLimit,
}: {
  label: string;
  value: ReactNode;
  used: number;
  limit: number | null;
  shownLimit?: string;
}) => (
  <Box>
    <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
      <Typography variant="body2">{label}</Typography>
      <Typography variant="body2" sx={{ fontWeight: 500 }}>
        {value}
        {limit !== null && ` / ${shownLimit ?? limit}`}
      </Typography>
    </Stack>
    {limit !== null && limit > 0 && (
      <LinearProgress
        variant="determinate"
        value={Math.min(100, (used / limit) * 100)}
        color={used >= limit ? 'error' : 'primary'}
        sx={{ mt: 0.5 }}
      />
    )}
  </Box>
);

const AssistantUsage = () => {
  const { t } = useTranslation();
  const usage = useMyUsage(false);
  return (
    <SettingsCard title={t('userSettings.assistantUsageTitle')}>
      {usage ? (
        <Box sx={{ mx: -1.5 }}>
          <UsageLine usage={usage} />
        </Box>
      ) : (
        <Skeleton width="60%" />
      )}
    </SettingsCard>
  );
};

/** The plan (subscription later) and what the user's content takes. */
export const PlanSection = () => {
  const { t, i18n } = useTranslation();
  const { data: settings } = useAdminSettings();
  const oidc =
    getSettingValue(SettingKeys.OPENID_CONNECTION, settings) === 'true';
  const dashboardUrl = import.meta.env.VITE_EXTERNAL_DASHBOARD_URL;
  const { data: usage, error } = useQuery({
    queryKey: ['my-usage'],
    queryFn: getMyUsage,
  });
  const number = (n: number) => n.toLocaleString(i18n.language);
  const limited =
    usage && Object.values(usage.limits).some((limit) => limit !== null);

  return (
    <Stack spacing={3}>
      <SettingsCard title={t('userSettings.planTitle')}>
        {usage?.plan && usage.plan !== 'unknown' && (
          <Typography variant="h6" component="p" data-testid="plan-name">
            {t(`plans.${usage.plan}`)}
          </Typography>
        )}
        <Typography variant="body2">
          {usage?.plan === 'unknown'
            ? t('userSettings.planUnknown')
            : limited
              ? t('userSettings.planLimited')
              : t('userSettings.planUnlimited')}
        </Typography>
        {usage?.subscriptionUrl && isWebUrl(usage.subscriptionUrl) && (
          <Box>
            <Button variant="contained" href={usage.subscriptionUrl}>
              {t('userSettings.changePlan')}
            </Button>
          </Box>
        )}
        {oidc && dashboardUrl && (
          <>
            <Typography variant="body2" color="text.secondary">
              {t('userSettings.subscriptionDescription')}
            </Typography>
            <Stack direction="row">
              <Button
                variant="contained"
                href={dashboardUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('subscription_dashboard')}
              </Button>
            </Stack>
          </>
        )}
      </SettingsCard>

      <SettingsCard
        title={t('userSettings.usageTitle')}
        description={t('userSettings.usageDescription')}
      >
        {error ? (
          <Typography color="error">{t('userSettings.usageFailed')}</Typography>
        ) : !usage ? (
          <Stack spacing={1}>
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </Stack>
        ) : (
          <Stack spacing={1.5} data-testid="usage-figures">
            <UsageRow
              label={t('userSettings.usageProjects')}
              value={number(usage.projects)}
              used={usage.projects}
              limit={usage.limits.projects}
            />
            <UsageRow
              label={t('userSettings.usageManifests')}
              value={number(usage.manifests)}
              used={usage.manifests}
              limit={usage.limits.manifests}
            />
            <UsageRow
              label={t('userSettings.usageMedia')}
              value={number(usage.media)}
              used={usage.media}
              limit={usage.limits.media}
            />
            <UsageRow
              label={t('userSettings.usageStorage')}
              value={formatBytes(usage.storageBytes, i18n.language)}
              used={usage.storageBytes}
              limit={usage.limits.storageBytes}
              shownLimit={
                usage.limits.storageBytes === null
                  ? undefined
                  : formatBytes(usage.limits.storageBytes, i18n.language)
              }
            />
            {usage.mediaInTrash > 0 && (
              <Typography variant="caption" color="text.secondary">
                {t('userSettings.usageTrash', { count: usage.mediaInTrash })}
              </Typography>
            )}
          </Stack>
        )}
      </SettingsCard>

      {isAssistantEnabled() && <AssistantUsage />}
    </Stack>
  );
};
