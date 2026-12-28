import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';

/** Settings, "Plan & usage": buying a plan. MMU and Stripe are mocked. */
const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';
const CHECKOUT = 'https://checkout.stripe.com/c/pay/cs_test_1';

const free = {
  projects: 3,
  storageBytes: 500e6,
  fileBytes: 20e6,
  people: 2,
  publishedProjects: 1,
  apiAccess: false,
};
const paid = {
  projects: null,
  storageBytes: 20e9,
  fileBytes: 500e6,
  people: null,
  publishedProjects: null,
  apiAccess: true,
};

test('chooses a plan, pays on the Stripe page and comes back with it', async ({
  page,
  context,
}) => {
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  let isPro = false;
  let purchase: unknown;
  const planPage = () => ({
    plan: isPro ? 'pro' : 'free',
    payments: true,
    subscription: isPro
      ? {
          plan: 'pro',
          status: 'active',
          renewsAt: '2099-01-15T12:00:00Z',
          endsAt: null,
        }
      : null,
    granted: null,
    limits: { free, pro: paid, max: paid },
    prices: [
      { plan: 'pro', interval: 'month', amounts: { eur: 2400, usd: 2000 } },
      { plan: 'pro', interval: 'year', amounts: { eur: 24480, usd: 20400 } },
      { plan: 'max', interval: 'month', amounts: { eur: 12000, usd: 10000 } },
    ],
  });
  await context.route(`${BACKEND}/users/me/usage`, (route) => {
    const limits = isPro ? paid : free;
    return route.fulfill({
      status: 200,
      json: {
        projects: 2,
        manifests: 0,
        media: 0,
        mediaInTrash: 0,
        storageBytes: 0,
        limits: {
          projects: limits.projects,
          manifests: null,
          media: null,
          storageBytes: limits.storageBytes,
        },
        plan: isPro ? 'pro' : 'free',
        computedAt: '2026-12-15T10:00:00Z',
      },
    });
  });
  await context.route(`${BACKEND}/billing`, (route) =>
    route.fulfill({ status: 200, json: planPage() }),
  );
  await context.route(`${BACKEND}/billing/checkout`, (route) => {
    purchase = route.request().postDataJSON();
    return route.fulfill({ status: 200, json: { url: CHECKOUT } });
  });
  // MMU learns of the payment when asked to look again.
  await context.route(`${BACKEND}/billing/refresh`, (route) => {
    isPro = true;
    return route.fulfill({ status: 200, json: planPage() });
  });
  await context.route(CHECKOUT, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<h1>Stripe payment page</h1>',
    }),
  );

  await page.goto('/app/settings/plan');
  await expect(page.getByTestId('plan-name')).toHaveText('Free');
  await expect(page.getByText('2 / 3')).toBeVisible();
  await page.getByRole('button', { name: 'Yearly' }).click();
  await page.getByRole('button', { name: 'Choose Pro' }).click();
  await expect(
    page.getByRole('heading', { name: 'Stripe payment page' }),
  ).toBeVisible();
  expect(purchase).toEqual({ plan: 'pro', interval: 'year', currency: 'eur' });

  await page.goto('/app/settings/plan?from=stripe');
  await expect(page.getByTestId('plan-name')).toHaveText('Pro');
  await expect(page.getByText(/Renews on January 15, 2099/)).toBeVisible();
  await expect(page.getByText('2 / 3')).toBeHidden();
  await expect(page).toHaveURL(/\/app\/settings\/plan$/);
  await expect(
    page.getByRole('button', { name: 'Manage subscription' }),
  ).toBeVisible();
});
