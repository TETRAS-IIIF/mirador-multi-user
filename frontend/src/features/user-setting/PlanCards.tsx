import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import type {
  Currency,
  Interval,
  PaidPlan,
  PlanPage,
  PlanPrice,
} from './api/billing.ts';
import type { Plan } from './api/usage.ts';
import { formatBytes } from './formatBytes.ts';

const PLANS: Plan[] = ['free', 'pro', 'max'];

/** A plan sold by the month only keeps its monthly price. */
const priceOf = (prices: PlanPrice[], plan: Plan, interval: Interval) => {
  const ofPlan = prices.filter((price) => price.plan === plan);
  return ofPlan.find((price) => price.interval === interval) ?? ofPlan[0];
};

const formatMoney = (cents: number, currency: Currency, language: string) =>
  new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);

interface PlanCardsProps {
  page: PlanPage;
  busy: boolean;
  onChoose: (purchase: {
    plan: PaidPlan;
    interval: Interval;
    currency: Currency;
  }) => void;
}

/** The plans side by side, with their limits and prices. */
export const PlanCards = ({ page, busy, onChoose }: PlanCardsProps) => {
  const { t, i18n } = useTranslation();
  const [interval, setInterval] = useState<Interval>('month');
  const [currency, setCurrency] = useState<Currency>('eur');
  const { plan: current, subscription, prices } = page;

  const limitsOf = (plan: Plan) => {
    const limits = page.limits[plan];
    const counted = (key: string, count: number | null) =>
      count === null
        ? t(`plans.${key}Unlimited`)
        : t(`plans.${key}`, { count });
    const size = (bytes: number | null) =>
      bytes === null ? '∞' : formatBytes(bytes, i18n.language);
    return [
      counted('projects', limits.projects),
      t('plans.storage', { size: size(limits.storageBytes) }),
      t('plans.file', { size: size(limits.fileBytes) }),
      counted('people', limits.people),
      counted('published', limits.publishedProjects),
      ...(limits.apiAccess ? [t('plans.api')] : []),
    ];
  };

  /** Only a higher plan, or any other one for who already subscribes. */
  const canChoose = (plan: Plan): plan is PaidPlan =>
    plan !== 'free' &&
    plan !== current &&
    (Boolean(subscription) || PLANS.indexOf(plan) > PLANS.indexOf(current!));

  return (
    <Stack spacing={2} sx={{ maxWidth: 960 }}>
      <Stack
        direction="row"
        spacing={2}
        useFlexGap
        sx={{ flexWrap: 'wrap', alignItems: 'center' }}
      >
        <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
          {t('plans.title')}
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={interval}
          onChange={(_, value: Interval | null) => value && setInterval(value)}
          aria-label={t('plans.interval')}
        >
          <ToggleButton value="month">{t('plans.monthly')}</ToggleButton>
          <ToggleButton value="year">{t('plans.yearly')}</ToggleButton>
        </ToggleButtonGroup>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={currency}
          onChange={(_, value: Currency | null) => value && setCurrency(value)}
          aria-label={t('plans.currency')}
        >
          <ToggleButton value="eur">€</ToggleButton>
          <ToggleButton value="usd">$</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns:
            'repeat(auto-fit, minmax(min(230px, 100%), 1fr))',
        }}
      >
        {PLANS.map((plan) => {
          const price = priceOf(prices, plan, interval);
          const months = price?.interval === 'year' ? 12 : 1;
          const money = (cents: number) =>
            formatMoney(cents, currency, i18n.language);
          return (
            <Paper
              key={plan}
              component="section"
              variant="outlined"
              aria-label={t(`plans.${plan}`)}
              sx={{
                p: 2,
                display: 'flex',
                flexDirection: 'column',
                gap: 1.5,
                ...(plan === current && { borderColor: 'primary.main' }),
              }}
            >
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="h6" component="h3">
                  {t(`plans.${plan}`)}
                </Typography>
                {plan === current && (
                  <Chip
                    size="small"
                    color="primary"
                    label={t('plans.current')}
                  />
                )}
              </Stack>
              <Box sx={{ minHeight: 68 }}>
                <Typography variant="h5" component="p">
                  {t('plans.perMonth', {
                    price: money(price ? price.amounts[currency] / months : 0),
                  })}
                </Typography>
                {price && (
                  <Typography variant="body2" color="text.secondary">
                    {months === 12
                      ? t('plans.billedYearly', {
                          price: money(price.amounts[currency]),
                        })
                      : t('plans.billedMonthly')}
                    {' · '}
                    {t(
                      currency === 'eur' ? 'plans.vatIncluded' : 'plans.noTax',
                    )}
                  </Typography>
                )}
              </Box>
              <Box
                component="ul"
                sx={{ m: 0, pl: 2.5, flexGrow: 1, typography: 'body2' }}
              >
                {limitsOf(plan).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </Box>
              {canChoose(plan) && (
                <Button
                  variant="contained"
                  disabled={busy}
                  onClick={() =>
                    onChoose({ plan, interval: price.interval, currency })
                  }
                >
                  {t('plans.choose', { plan: t(`plans.${plan}`) })}
                </Button>
              )}
            </Paper>
          );
        })}
      </Box>
    </Stack>
  );
};
