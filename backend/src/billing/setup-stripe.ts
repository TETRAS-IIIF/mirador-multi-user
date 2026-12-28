import type Stripe from 'stripe';
import type { PaidPlan } from '../plans/plans';
import { PAID_PLANS } from './billing.rules';
import {
  CATALOG,
  CURRENCIES,
  DEFAULT_CURRENCY,
  lookupKey,
  MMU_LABEL,
  MMU_PORTAL,
  PLAN_LABEL,
  TAX_BEHAVIOR,
  WEBHOOK_EVENTS,
  WEBHOOK_PATH,
} from './stripe-catalog';
import { STRIPE_API_VERSION } from './stripe.client';

type Offer = (typeof CATALOG)[number];
type Log = (line: string) => void;
export type Instance = { frontendUrl: string; backendUrl: string };

/** Every item of a Stripe list, whatever the number of pages. */
const all = <T>(list: {
  autoPagingToArray(options: { limit: number }): Promise<T[]>;
}) => list.autoPagingToArray({ limit: 1000 });

/**
 * Creates in Stripe what MMU sells (stripe-catalog.ts): products, prices,
 * customer portal and webhook. Safe to run again: what is already right is
 * left alone. Returns the webhook's secret when it was just created, the only
 * time Stripe gives it.
 */
export async function setupStripe(
  stripe: Stripe,
  instance: Instance,
  log: Log,
): Promise<{ webhookSecret: string | null }> {
  const products = await setupProducts(stripe, log);
  const prices = new Map<PaidPlan, string[]>();
  for (const offer of CATALOG) {
    const price = await setupPrice(stripe, offer, products[offer.plan], log);
    prices.set(offer.plan, [...(prices.get(offer.plan) ?? []), price]);
  }
  await setupPortal(stripe, instance, products, prices, log);
  return { webhookSecret: await setupWebhook(stripe, instance, log) };
}

async function setupProducts(stripe: Stripe, log: Log) {
  const known = await all(stripe.products.list({ active: true, limit: 100 }));
  const ids = {} as Record<PaidPlan, string>;
  for (const plan of PAID_PLANS) {
    const found = known.find(({ metadata }) => metadata[MMU_LABEL] === plan);
    const name = `MMU ${plan[0].toUpperCase()}${plan.slice(1)}`;
    ids[plan] =
      found?.id ??
      (await stripe.products.create({ name, metadata: { [MMU_LABEL]: plan } }))
        .id;
    log(`Product ${name}: ${found ? 'kept' : 'created'}`);
  }
  return ids;
}

/** Amounts of a price can't change: another one takes its place. */
async function setupPrice(
  stripe: Stripe,
  offer: Offer,
  product: string,
  log: Log,
): Promise<string> {
  const key = lookupKey(offer.plan, offer.interval);
  const { data } = await stripe.prices.list({
    lookup_keys: [key],
    active: true,
    limit: 1,
    expand: ['data.currency_options'],
  });
  const current = data[0];
  if (current && isUpToDate(current, offer, product)) {
    log(`Price ${key}: kept`);
    return current.id;
  }

  const others = CURRENCIES.filter((currency) => currency !== DEFAULT_CURRENCY);
  const price = await stripe.prices.create({
    product,
    lookup_key: key,
    transfer_lookup_key: true,
    recurring: { interval: offer.interval },
    currency: DEFAULT_CURRENCY,
    unit_amount: offer.amounts[DEFAULT_CURRENCY],
    tax_behavior: TAX_BEHAVIOR[DEFAULT_CURRENCY],
    currency_options: Object.fromEntries(
      others.map((currency) => [
        currency,
        {
          unit_amount: offer.amounts[currency],
          tax_behavior: TAX_BEHAVIOR[currency],
        },
      ]),
    ),
    metadata: { [PLAN_LABEL]: offer.plan },
  });
  if (current) await stripe.prices.update(current.id, { active: false });
  log(
    current
      ? `Price ${key}: replaced (current subscribers keep the old one)`
      : `Price ${key}: created`,
  );
  return price.id;
}

function isUpToDate(price: Stripe.Price, offer: Offer, product: string) {
  const ofProduct =
    typeof price.product === 'string' ? price.product : price.product.id;
  return (
    ofProduct === product &&
    price.metadata[PLAN_LABEL] === offer.plan &&
    price.currency === DEFAULT_CURRENCY &&
    price.recurring?.interval === offer.interval &&
    CURRENCIES.every((currency) => {
      const option = price.currency_options?.[currency];
      return (
        option?.unit_amount === offer.amounts[currency] &&
        option.tax_behavior === TAX_BEHAVIOR[currency]
      );
    })
  );
}

async function setupPortal(
  stripe: Stripe,
  { frontendUrl }: Instance,
  products: Record<PaidPlan, string>,
  prices: Map<PaidPlan, string[]>,
  log: Log,
) {
  const settings = {
    default_return_url: `${frontendUrl}/app/settings/plan`,
    features: {
      customer_update: {
        enabled: true,
        allowed_updates: ['name', 'address', 'tax_id'],
      },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      // What is paid for stays until the end of the period.
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        // At once, the difference paid or credited. Not schedule_at_period_end:
        // Pro yearly to Max monthly would wait for the end of the year.
        proration_behavior: 'always_invoice',
        products: PAID_PLANS.map((plan) => ({
          product: products[plan],
          prices: prices.get(plan) ?? [],
        })),
      },
    },
    metadata: { [MMU_LABEL]: MMU_PORTAL },
  } satisfies Stripe.BillingPortal.ConfigurationCreateParams;

  const known = await all(
    stripe.billingPortal.configurations.list({ active: true, limit: 100 }),
  );
  const found = known.find(
    ({ metadata }) => metadata?.[MMU_LABEL] === MMU_PORTAL,
  );
  if (found) {
    await stripe.billingPortal.configurations.update(found.id, settings);
  } else {
    await stripe.billingPortal.configurations.create(settings);
  }
  log(`Customer portal: ${found ? 'updated' : 'created'}`);
}

async function setupWebhook(
  stripe: Stripe,
  { backendUrl }: Instance,
  log: Log,
): Promise<string | null> {
  const url = `${backendUrl}${WEBHOOK_PATH}`;
  if (!url.startsWith('https://')) {
    log(
      `Webhook: skipped, Stripe can't reach ${url}. On your machine: stripe listen --forward-to ${url}`,
    );
    return null;
  }
  const known = await all(stripe.webhookEndpoints.list({ limit: 100 }));
  const found = known.find((endpoint) => endpoint.url === url);
  if (found) {
    await stripe.webhookEndpoints.update(found.id, {
      enabled_events: [...WEBHOOK_EVENTS],
      disabled: false,
    });
    log('Webhook: kept, with the same secret');
    return null;
  }
  const created = await stripe.webhookEndpoints.create({
    url,
    enabled_events: [...WEBHOOK_EVENTS],
    // The version the code is written for, not the account's.
    api_version: STRIPE_API_VERSION,
    description: 'MMU plans',
  });
  log('Webhook: created');
  return created.secret ?? null;
}
