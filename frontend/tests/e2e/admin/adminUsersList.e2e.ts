import { expect, Page, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUserWithTerms } from '../helpers/data';

/**
 * Admin users tab: search, filter, sort, pages and export are done by the
 * server. MMU is mocked; the mock records each query the page sends.
 */
const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';

const admin = { ...mockUserWithTerms, _isAdmin: true };
const userNumber = (n: number) => ({
  ...mockUserWithTerms,
  id: 100 + n,
  mail: `user${n}@example.org`,
  name: `user${n}`,
  _isAdmin: false,
  loginCounter: n,
  projectCount: n % 4,
  manifestCount: 0,
  mediaCount: 0,
});

let asked: URLSearchParams[];
let failList: boolean;

/** The last list query the page sent. */
const lastQuery = () => asked.at(-1)!;

async function openUsersTab(page: Page) {
  await page.goto('/app/admin/users');
  await expect(page.getByText('60 users')).toBeVisible();
}

test.beforeEach(async ({ page, context }) => {
  asked = [];
  failList = false;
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
  await context.route(`${BACKEND}/user-management/users?*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    if (failList) return route.fulfill({ status: 500, json: {} });
    const page = Number(query.get('page'));
    const pageSize = Number(query.get('pageSize'));
    const search = query.get('search');
    const total = search ? 1 : 60;
    const items = search
      ? [userNumber(7)]
      : Array.from({ length: pageSize }, (_, i) =>
          userNumber((page - 1) * pageSize + i + 1),
        ).filter((u) => u.id - 100 <= total);
    return route.fulfill({
      status: 200,
      json: { items, total, page, pageSize },
    });
  });
});

test('pages are asked from the server, 25 users at a time', async ({
  page,
}) => {
  await openUsersTab(page);
  expect(lastQuery().get('page')).toBe('1');
  expect(lastQuery().get('pageSize')).toBe('25');
  await expect(page.getByText('user25@example.org')).toBeVisible();

  await page.getByRole('button', { name: 'Go to page 3' }).click();
  await expect(page.getByText('user51@example.org')).toBeVisible();
  expect(lastQuery().get('page')).toBe('3');
});

test('search, filter and sort are sent to the server and restart at page 1', async ({
  page,
}) => {
  await openUsersTab(page);
  await page.getByRole('button', { name: 'Go to page 2' }).click();
  await expect.poll(() => lastQuery().get('page')).toBe('2');

  await page.getByLabel(/search mail, name or id/i).fill('user7');
  await expect(page.getByText('1 user', { exact: true })).toBeVisible();
  expect(lastQuery().get('search')).toBe('user7');
  expect(lastQuery().get('page')).toBe('1');
  await page.getByLabel(/search mail, name or id/i).fill('');
  await expect(page.getByText('60 users')).toBeVisible();

  await page.getByRole('button', { name: /^to validate$/i }).click();
  await expect.poll(() => lastQuery().get('filter')).toBe('toValidate');

  const projects = page.getByRole('columnheader', { name: /^projects$/i });
  await projects.click();
  await expect.poll(() => lastQuery().get('sort')).toBe('projectCount');
  expect(lastQuery().get('order')).toBe('asc');
  await projects.click();
  await expect.poll(() => lastQuery().get('order')).toBe('desc');
  await expect(projects).toHaveAttribute('aria-sort', 'descending');
});

test('the export downloads the users matching the search and filter', async ({
  page,
  context,
}) => {
  let exported: URLSearchParams | undefined;
  await context.route(`${BACKEND}/user-management/users/export?*`, (route) => {
    exported = new URL(route.request().url()).searchParams;
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/csv; charset=utf-8' },
      body: 'id,mail\r\n"1","a@example.org"\r\n',
    });
  });
  await openUsersTab(page);
  await page.getByRole('button', { name: /^admins$/i }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /export csv/i }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^users-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  expect(exported?.get('filter')).toBe('admins');
  expect(exported?.has('page')).toBe(false);
});

test('says when the list cannot be loaded', async ({ page }) => {
  failList = true;
  await page.goto('/app/admin/users');
  await expect(
    page.getByText(/the users list could not be loaded/i),
  ).toBeVisible();
});
