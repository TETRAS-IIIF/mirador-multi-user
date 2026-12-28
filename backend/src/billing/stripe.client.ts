import type Stripe from 'stripe';

// The package's CommonJS build exports the class itself, so a default import
// would be undefined at runtime.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const StripeClient: typeof Stripe = require('stripe');

export const STRIPE_CLIENT = Symbol('stripeClient');

/** The version of the API this code is written for. */
export const STRIPE_API_VERSION = StripeClient.API_VERSION;

/** Null without STRIPE_SECRET_KEY: only administrators give plans then. */
export const createStripeClient = (
  key: string | undefined = process.env.STRIPE_SECRET_KEY,
): Stripe | null =>
  key?.trim()
    ? new StripeClient(key.trim(), { timeout: 10_000, maxNetworkRetries: 2 })
    : null;

export const stripeClientProvider = {
  provide: STRIPE_CLIENT,
  useFactory: () => createStripeClient(),
};
