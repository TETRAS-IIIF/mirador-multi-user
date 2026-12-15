import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUserWithTerms } from '../helpers/data';

/** Admin page: one tab per section, the tab in the URL. MMU is mocked. */
const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';

const admin = {
  ...mockUserWithTerms,
  _isAdmin: true,
  lastConnectedAt: '2026-12-01T10:00:00.000Z',
  loginCounter: 12,
  projectCount: 3,
  manifestCount: 2,
  mediaCount: 5,
};
/** Signed up, never logged in, mail not confirmed yet. */
const newcomer = {
  ...mockUserWithTerms,
  id: 42,
  mail: 'newcomer@example.org',
  name: 'newcomer',
  _isAdmin: false,
  isEmailConfirmed: false,
  termsValidatedAt: null,
  lastConnectedAt: null,
  loginCounter: 0,
  projectCount: 0,
  manifestCount: 0,
  mediaCount: 0,
};

test.beforeEach(async ({ page, context }) => {
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  // Registered last, so they win over the helpers' answers.
  await context.route(`${BACKEND}/auth/profile`, (route) =>
    route.fulfill({ status: 200, json: admin }),
  );
  // One page with both users, whatever the query (see adminUsersList.e2e.ts).
  await context.route(`${BACKEND}/user-management/users?*`, (route) =>
    route.fulfill({
      status: 200,
      json: { items: [admin, newcomer], total: 2, page: 1, pageSize: 25 },
    }),
  );
  // Public settings, and the admin-only ones: the backend would answer 401
  // to the fake token, which logs the user out.
  for (const path of ['settings', 'settings/admin']) {
    await context.route(`${BACKEND}/${path}`, (route) =>
      route.fulfill({
        status: 200,
        json: {
          mutableSettings: [{ id: 1, key: 'ALLOW_NEW_USER', value: 'true' }],
          unMutableSettings: [['INSTANCE_NAME', 'e2e instance']],
        },
      }),
    );
  }
});

test('the admin page opens on the users tab, with what each user owns', async ({
  page,
}) => {
  await page.goto('/app/admin');

  await expect(page.getByRole('tab', { name: /^users$/i })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const adminRow = page.getByRole('row').filter({ hasText: admin.mail });
  // Login count, projects, manifests, media.
  for (const value of ['12', '3', '2', '5']) {
    await expect(
      adminRow.getByRole('cell', { name: value, exact: true }),
    ).toBeVisible();
  }
  const newcomerRow = page.getByRole('row').filter({ hasText: newcomer.mail });
  // Never logged in: no date, not "1970".
  await expect(newcomerRow).not.toContainText('1970');
  await expect(
    newcomerRow.getByRole('cell', { name: '-', exact: true }),
  ).toHaveCount(2);

  // A user still to validate can be validated, an admin already done can't.
  const validate = page.getByRole('button', {
    name: /validate terms of use and mail/i,
  });
  await newcomerRow.getByRole('button', { name: /expand row/i }).click();
  await expect(validate).toBeEnabled();
  await newcomerRow.getByRole('button', { name: /expand row/i }).click();
  // Wait for the row to finish closing: it unmounts at the end.
  await expect(validate).toHaveCount(0);
  await adminRow.getByRole('button', { name: /expand row/i }).click();
  await expect(validate).toBeDisabled();
});

test('each tab has its own URL, and Back returns to the previous tab', async ({
  page,
}) => {
  await page.goto('/app/admin/users');

  await page.getByRole('tab', { name: /^settings$/i }).click();
  await expect(page).toHaveURL(/\/app\/admin\/settings$/);
  await expect(page.getByText(/mutable settings/i)).toBeVisible();
  await expect(page.getByText(admin.mail)).toHaveCount(0);

  await page.getByRole('tab', { name: /^system$/i }).click();
  await expect(page).toHaveURL(/\/app\/admin\/system$/);
  await expect(
    page.getByRole('button', { name: /send test mail/i }),
  ).toBeVisible();
  await expect(page.getByText('e2e instance')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/app\/admin\/settings$/);
  await expect(page.getByRole('tab', { name: /^settings$/i })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('a tab opens from its URL', async ({ page }) => {
  await page.goto('/app/admin/system');
  await expect(page.getByRole('tab', { name: /^system$/i })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByRole('button', { name: /send test mail/i }),
  ).toBeVisible();
});

test('an unknown admin tab leads home', async ({ page }) => {
  await page.goto('/app/admin/nope');
  await expect(page).toHaveURL(/\/app\/projects$/);
});
