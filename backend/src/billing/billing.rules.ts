import type { PaidPlan, Plan } from '../plans/plans';
import type { Billing } from './entities/billing.entity';

/** Paid plans, the smallest first. */
export const PAID_PLANS: readonly PaidPlan[] = ['pro', 'max'];

export const isPaidPlan = (value: unknown): value is PaidPlan =>
  PAID_PLANS.includes(value as PaidPlan);

/**
 * Statuses that give the plan. `past_due`: a payment failed and Stripe is
 * trying again; it then cancels the subscription (see ENVIRONMENT.md).
 */
const PAID_STATUSES = ['active', 'trialing', 'past_due'];

/** Statuses of a subscription that is over, or never started. */
const OVER_STATUSES = ['canceled', 'incomplete', 'incomplete_expired'];

export const givesPlan = (status: string | null | undefined): boolean =>
  !!status && PAID_STATUSES.includes(status);

/** Still there, paid or not: a second one must not be sold next to it. */
export const isOpen = (status: string | null | undefined): boolean =>
  !!status && !OVER_STATUSES.includes(status);

type PlanSource = Pick<
  Billing,
  'plan' | 'status' | 'grantedPlan' | 'grantedUntil'
>;

/** The plan given by an administrator, while it lasts. */
export const grantedPlan = (
  row: PlanSource | null,
  now: Date = new Date(),
): PaidPlan | null =>
  row?.grantedPlan && row.grantedUntil && row.grantedUntil > now
    ? row.grantedPlan
    : null;

/** The highest of the subscription's plan and the one given by an admin. */
export function planOfBilling(
  row: PlanSource | null,
  now: Date = new Date(),
): Plan {
  const subscribed = givesPlan(row?.status) ? row!.plan : null;
  const granted = grantedPlan(row, now);
  return (
    [...PAID_PLANS]
      .reverse()
      .find((plan) => plan === subscribed || plan === granted) ?? 'free'
  );
}
