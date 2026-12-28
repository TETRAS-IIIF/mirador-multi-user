import type { PaidPlan } from '../plans/plans';

export const CURRENCIES = ['eur', 'usd'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const INTERVALS = ['month', 'year'] as const;
export type Interval = (typeof INTERVALS)[number];

/**
 * What is sold. The setup script (setup-stripe.ts) creates it in Stripe and
 * the plan page shows it: after a change here, run the script again.
 *
 * Amounts in cents. € prices include 20% VAT (€20, €204 and €100 without) and $
 * prices are before tax: once a price exists, Stripe doesn't let that change
 * (TAX_BEHAVIOR).
 */
export const CATALOG: readonly {
  plan: PaidPlan;
  interval: Interval;
  amounts: Record<Currency, number>;
}[] = [
  { plan: 'pro', interval: 'month', amounts: { eur: 24_00, usd: 20_00 } },
  { plan: 'pro', interval: 'year', amounts: { eur: 244_80, usd: 204_00 } },
  { plan: 'max', interval: 'month', amounts: { eur: 120_00, usd: 100_00 } },
];

/** The default currency of every price: Stripe wants the same everywhere. */
export const DEFAULT_CURRENCY: Currency = 'eur';

export const TAX_BEHAVIOR: Record<Currency, 'inclusive' | 'exclusive'> = {
  eur: 'inclusive',
  usd: 'exclusive',
};

/** Finds a price in Stripe without its id, which differs per account. */
export const lookupKey = (plan: PaidPlan, interval: Interval) =>
  `mmu_${plan}_${interval}`;

/** Marks what the setup script created, and the plan a price gives. */
export const PLAN_LABEL = 'plan';
export const MMU_LABEL = 'mmu';
export const MMU_PORTAL = 'plans';

export const WEBHOOK_PATH = '/billing/webhook';

/** Events after which a customer's subscription is read again. */
export const WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'customer.deleted',
  'customer.subscription.created',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'customer.subscription.updated',
] as const;
