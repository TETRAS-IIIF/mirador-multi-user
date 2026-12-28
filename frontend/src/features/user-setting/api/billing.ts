import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';
import type { Plan } from './usage.ts';

export type PaidPlan = Exclude<Plan, 'free'>;
export type Interval = 'month' | 'year';
export type Currency = 'eur' | 'usd';

/** Null: no limit. */
export interface PlanLimits {
  projects: number | null;
  storageBytes: number | null;
  fileBytes: number | null;
  people: number | null;
  publishedProjects: number | null;
  apiAccess: boolean;
}

export interface PlanPrice {
  plan: PaidPlan;
  interval: Interval;
  /** In cents. € with VAT, $ before tax. */
  amounts: Record<Currency, number>;
}

/** The plan of a user and where it comes from. */
export interface PlanStatus {
  /** Null: no plans on this instance. */
  plan: Plan | null;
  subscription: {
    plan: PaidPlan | null;
    /** Stripe's status: active, past_due, unpaid... */
    status: string;
    renewsAt: string | null;
    /** Cancelled, and running until then. */
    endsAt: string | null;
  } | null;
  /** Given by an administrator. */
  granted: { plan: PaidPlan; until: string } | null;
}

export interface PlanPage extends PlanStatus {
  /** Whether plans can be bought here. */
  payments: boolean;
  limits: Record<Plan, PlanLimits>;
  prices: PlanPrice[];
}

const call = async (
  path: string,
  what: string,
  method: 'GET' | 'POST' = 'GET',
  body?: object,
) => {
  const response = await fetch(`${import.meta.env.VITE_BACKEND_URL}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${storage.getToken()}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  return throwIfNotOk(response, what).json();
};

export const getPlanPage = (): Promise<PlanPage> =>
  call('billing', 'Loading the plans');

/** Same, after asking Stripe: a payment just made may not be known yet. */
export const refreshPlanPage = (): Promise<PlanPage> =>
  call('billing/refresh', 'Refreshing the plan', 'POST');

/** Stripe page to pay for a plan, or to change the current one. */
export const getCheckoutUrl = async (purchase: {
  plan: PaidPlan;
  interval: Interval;
  currency: Currency;
}): Promise<string> =>
  (await call('billing/checkout', 'Opening the payment page', 'POST', purchase))
    .url;

/** Stripe page to change card, see invoices, change plan or cancel. */
export const getPortalUrl = async (): Promise<string> =>
  (await call('billing/portal', 'Opening the subscription page', 'POST')).url;
