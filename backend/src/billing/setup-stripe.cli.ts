/**
 * Sets up a Stripe account for the plans (see ENVIRONMENT.md, "Payments").
 *
 *   npm run billing:setup             with a test key
 *   npm run billing:setup -- --live   with a live key
 */
import { setupStripe } from './setup-stripe';
import { createStripeClient } from './stripe.client';

async function main() {
  const key = process.env.STRIPE_SECRET_KEY ?? '';
  const stripe = createStripeClient(key);
  const { FRONTEND_URL, BACKEND_URL } = process.env;
  if (!stripe || !FRONTEND_URL || !BACKEND_URL) {
    throw new Error('Set STRIPE_SECRET_KEY, FRONTEND_URL and BACKEND_URL');
  }
  const live = key.includes('_live_');
  if (live !== process.argv.includes('--live')) {
    throw new Error(
      live
        ? 'This is a live key: add "-- --live" to set up the real account'
        : 'This is a test key: remove "--live"',
    );
  }

  console.log(`Stripe account in ${live ? 'LIVE' : 'test'} mode`);
  const { webhookSecret } = await setupStripe(
    stripe,
    { frontendUrl: FRONTEND_URL, backendUrl: BACKEND_URL },
    console.log,
  );
  if (webhookSecret) {
    console.log(
      `\nShown only once. Add it to .env, then restart the backend:\nSTRIPE_WEBHOOK_SECRET=${webhookSecret}`,
    );
  }
}

main().catch((error) => {
  console.error((error as Error).message);
  process.exit(1);
});
