import { useEffect, useState } from 'react';
import { Alert, Box, Button, Skeleton, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { toastError } from '../../utils/toastError.tsx';
import { SettingsCard } from './SettingsCard.tsx';
import { PlanCards } from './PlanCards.tsx';
import {
  getCheckoutUrl,
  getPlanPage,
  getPortalUrl,
  refreshPlanPage,
} from './api/billing.ts';

/** Statuses of a subscription whose payment is late: the plan is kept. */
const PAYMENT_LATE = 'past_due';
const PAID = ['active', 'trialing'];

/** The user's plan, how long it lasts, and the ones they can move to. */
export const MyPlan = ({ isAdmin }: { isAdmin: boolean }) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  // Read once: the address is cleaned as soon as the plan is up to date.
  const [backFromStripe] = useState(params.get('from') === 'stripe');
  const [busy, setBusy] = useState(false);

  const { data: page, error } = useQuery({
    queryKey: ['billing'],
    queryFn: async () => {
      if (!backFromStripe) return getPlanPage();
      const fresh = await refreshPlanPage().catch(getPlanPage);
      await queryClient.invalidateQueries({ queryKey: ['my-usage'] });
      return fresh;
    },
  });

  useEffect(() => {
    if (page && params.has('from')) setParams({}, { replace: true });
  }, [page, params, setParams]);

  // "Back" from Stripe can show this page as it was left, button disabled.
  useEffect(() => {
    const enable = () => setBusy(false);
    window.addEventListener('pageshow', enable);
    return () => window.removeEventListener('pageshow', enable);
  }, []);

  /** Leaves for a Stripe page. */
  const open = async (getUrl: () => Promise<string>) => {
    setBusy(true);
    try {
      window.location.assign(await getUrl());
    } catch (cause) {
      setBusy(false);
      toastError(t, {
        what: t('plans.openFailed'),
        error: cause,
        retry: () => open(getUrl),
      });
    }
  };

  const day = (value: string) =>
    new Date(value).toLocaleDateString(i18n.language, { dateStyle: 'long' });

  if (error) {
    return (
      <SettingsCard title={t('userSettings.planTitle')}>
        <Typography color="error">{t('plans.failed')}</Typography>
      </SettingsCard>
    );
  }
  if (!page?.plan) {
    return (
      <SettingsCard title={t('userSettings.planTitle')}>
        <Skeleton width="40%" />
      </SettingsCard>
    );
  }

  const { subscription, granted, payments } = page;
  return (
    <>
      <SettingsCard title={t('userSettings.planTitle')}>
        <Typography variant="h6" component="p" data-testid="plan-name">
          {t(`plans.${page.plan}`)}
        </Typography>
        <Typography variant="body2">
          {isAdmin ? t('plans.admin') : t('userSettings.planLimited')}
        </Typography>
        {granted && (
          <Typography variant="body2">
            {t('plans.granted', {
              plan: t(`plans.${granted.plan}`),
              date: day(granted.until),
            })}
          </Typography>
        )}
        {subscription?.status === PAYMENT_LATE && (
          <Alert severity="warning">{t('plans.paymentLate')}</Alert>
        )}
        {subscription &&
          subscription.status !== PAYMENT_LATE &&
          !PAID.includes(subscription.status) && (
            <Alert severity="error">{t('plans.unpaid')}</Alert>
          )}
        {subscription?.endsAt && (
          <Typography variant="body2">
            {t('plans.endsOn', { date: day(subscription.endsAt) })}
          </Typography>
        )}
        {subscription?.renewsAt && PAID.includes(subscription.status) && (
          <Typography variant="body2">
            {t('plans.renewsOn', { date: day(subscription.renewsAt) })}
          </Typography>
        )}
        {payments && subscription && (
          <Box>
            <Button
              variant="outlined"
              disabled={busy}
              onClick={() => open(getPortalUrl)}
            >
              {t('plans.manage')}
            </Button>
          </Box>
        )}
        {!payments && !isAdmin && (
          <Typography variant="body2" color="text.secondary">
            {t('plans.notSold')}
          </Typography>
        )}
      </SettingsCard>
      {payments && !isAdmin && (
        <PlanCards
          page={page}
          busy={busy}
          onChoose={(purchase) => open(() => getCheckoutUrl(purchase))}
        />
      )}
    </>
  );
};
