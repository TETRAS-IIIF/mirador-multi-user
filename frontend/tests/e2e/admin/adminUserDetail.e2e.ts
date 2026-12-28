import { expect, Page, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUserWithTerms } from '../helpers/data';

/** Admin page of one user: account, content, actions. MMU is mocked. */
const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';

const admin = { ...mockUserWithTerms, _isAdmin: true };
const alice = {
  ...mockUserWithTerms,
  id: 7,
  mail: 'alice@example.org',
  name: 'alice',
  _isAdmin: false,
  createdAt: '2026-01-02T10:00:00.000Z',
  lastConnectedAt: '2026-12-01T10:00:00.000Z',
  loginCounter: 4,
  projectCount: 12,
  manifestCount: 1,
  mediaCount: 0,
  suspendedAt: null as string | null,
};

/** The plan given to alice, null: none. */
let granted: { plan: string; until: string } | null;

/** Every action posted, as `<userId>/<action>`. */
let actions: string[];

const mockAdmin = async (page: Page) => {
  const context = page.context();
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await context.route(`${BACKEND}/auth/profile`, (route) =>
    route.fulfill({ status: 200, json: admin }),
  );
  for (const path of ['settings', 'settings/admin']) {
    await context.route(`${BACKEND}/${path}`, (route) =>
      route.fulfill({
        status: 200,
        json: { mutableSettings: [], unMutableSettings: [] },
      }),
    );
  }
  await context.route(`${BACKEND}/user-management/users?*`, (route) =>
    route.fulfill({
      status: 200,
      json: { items: [alice], total: 1, page: 1, pageSize: 25 },
    }),
  );
  // The user page, and its actions: a suspension shows on the next load.
  await context.route(
    new RegExp(`${BACKEND}/user-management/users/\\d+(/[a-z-]+)?$`),
    (route) => {
      const [, id, action] =
        /users\/(\d+)(?:\/([a-z-]+))?$/.exec(route.request().url()) ?? [];
      if (action === 'plan') {
        const request = route.request();
        if (request.method() === 'PUT') {
          const { plan, until } = request.postDataJSON();
          granted = plan && { plan, until: `${until}T12:00:00Z` };
        }
        return route.fulfill({
          status: 200,
          json: { plan: granted?.plan ?? 'free', subscription: null, granted },
        });
      }
      if (action) {
        actions.push(`${id}/${action}`);
        if (action === 'suspend') alice.suspendedAt = '2026-12-10T08:00:00Z';
        if (action === 'reactivate') alice.suspendedAt = null;
        return route.fulfill({ status: 204 });
      }
      if (id !== String(alice.id)) {
        return route.fulfill({ status: 404, json: { message: 'Not found' } });
      }
      return route.fulfill({
        status: 200,
        json: {
          user: alice,
          latestProjects: [
            { id: 3, title: 'Atlas', createdAt: '2026-11-01T00:00:00Z' },
          ],
          latestManifests: [
            { id: 9, title: 'Codex', createdAt: '2026-10-01T00:00:00Z' },
          ],
          latestMedia: [],
        },
      });
    },
  );
};

test.beforeEach(async ({ page }) => {
  actions = [];
  granted = null;
  alice.suspendedAt = null;
  await mockAdmin(page);
});

test('a row opens the user page, and Back returns to the same list view', async ({
  page,
}) => {
  await page.goto('/app/admin/users?filter=inactive');
  await page.getByRole('link', { name: alice.mail }).click();

  await expect(page).toHaveURL(/\/app\/admin\/users\/7$/);
  await expect(page.getByRole('heading', { name: 'alice' })).toBeVisible();
  await expect(page.getByText('Atlas')).toBeVisible();
  await expect(page.getByText('Codex')).toBeVisible();
  await expect(page.getByText(/projects \(12\)/i)).toBeVisible();

  await page.getByRole('button', { name: /all users/i }).click();
  await expect(page).toHaveURL(/\/app\/admin\/users\?filter=inactive$/);
  await expect(
    page.getByRole('button', { name: /inactive/i, pressed: true }),
  ).toBeVisible();
});

test('suspend asks first, then shows the account as suspended; reactivate undoes it', async ({
  page,
}) => {
  await page.goto('/app/admin/users/7');
  await page.getByRole('button', { name: /^suspend$/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(alice.mail);
  await dialog.getByRole('button', { name: /^suspend$/i }).click();

  await expect(page.getByText(/suspended since/i)).toBeVisible();
  expect(actions).toEqual(['7/suspend']);
  // No impersonating a suspended account.
  await expect(
    page.getByRole('button', { name: /impersonate/i }),
  ).toBeDisabled();

  await page.getByRole('button', { name: /reactivate/i }).click();
  await expect(page.getByText(/suspended since/i)).toHaveCount(0);
  expect(actions).toEqual(['7/suspend', '7/reactivate']);
});

test('sends a password reset link', async ({ page }) => {
  await page.goto('/app/admin/users/7');
  await page.getByRole('button', { name: /password reset link/i }).click();
  await expect(page.getByText(/reset link sent/i)).toBeVisible();
  expect(actions).toEqual(['7/password-reset']);
});

test('delete needs the mail typed and says what goes with the account', async ({
  page,
}) => {
  let deleted = false;
  await page.context().route(`${BACKEND}/user-management/delete/7`, (route) => {
    deleted = true;
    return route.fulfill({ status: 200, json: {} });
  });
  await page.goto('/app/admin/users/7');
  await page.getByRole('button', { name: /delete user/i }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('(out of 12)');
  const confirm = dialog.getByRole('button', { name: /delete permanently/i });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox').fill('someone@example.org');
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox').fill(alice.mail);
  await confirm.click();

  await expect(page).toHaveURL(/\/app\/admin\/users$/);
  expect(deleted).toBe(true);
});

test('an unknown user says so, with a way back', async ({ page }) => {
  await page.goto('/app/admin/users/999');
  await expect(page.getByText(/could not be loaded/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /all users/i })).toBeVisible();
});

test('gives a plan until a date, then takes it back', async ({ page }) => {
  await page.goto('/app/admin/users/7');
  await expect(page.getByText('Current plan: Free')).toBeVisible();
  await page.getByLabel('Plan to give').click();
  await page.getByRole('option', { name: 'Max' }).click();
  await page.getByLabel(/until/i).fill('2099-12-31');
  await page.getByRole('button', { name: /give a plan/i }).click();

  await expect(page.getByText('Current plan: Max')).toBeVisible();
  await expect(page.getByText(/until December 31, 2099/)).toBeVisible();
  await page.getByRole('button', { name: /take back/i }).click();
  await expect(page.getByText('Current plan: Free')).toBeVisible();
});
