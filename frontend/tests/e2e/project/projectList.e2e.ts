import { BrowserContext, expect, Page, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockProjects, mockUser } from '../helpers/data';
import { BACKEND_URL } from '../helpers/settings';

/**
 * Search, filters, sort and paging of the project list: the shared list
 * toolbar, with its state in the URL.
 */

const DAY = 86_400_000;
const projects = Array.from({ length: 30 }, (_, i) => {
  const updated = new Date(Date.UTC(2026, 0, 1) + i * DAY).toISOString();
  return {
    ...mockProjects[0],
    id: i + 1,
    title:
      i < 3 ? `Codex ${i + 1}` : `Project ${String(i + 1).padStart(2, '0')}`,
    description: i === 5 ? 'About the Códice Mendoza' : '',
    tags: i < 2 ? ['aztec'] : [],
    shared: i % 3 === 0,
    ownerId: i % 3 === 0 ? 999 : mockUser.id,
    created_at: updated,
    updated_at: updated,
  };
});

const open = async (context: BrowserContext, page: Page, path: string) => {
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await context.route(
    `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(projects),
      }),
  );
  await page.goto(path, { waitUntil: 'networkidle' });
};

const count = (page: Page) => page.getByTestId('list-count');
const cards = (page: Page) =>
  page.getByRole('button', { name: /open project/i });

test('pages the list, newest first, with a count', async ({
  page,
  context,
}) => {
  await open(context, page, '/app/projects');
  await expect(count(page)).toHaveText('1–20 of 30 projects');
  await expect(cards(page)).toHaveCount(20);
  await expect(page.getByText('Project 30', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Go to page 2' }).click();
  await expect(page).toHaveURL(/\/app\/projects\?page=2$/);
  await expect(cards(page)).toHaveCount(10);

  // The back button returns to page 1.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/projects$/);
  await expect(cards(page)).toHaveCount(20);
});

test('searches without accents, filters, and keeps it all in the URL', async ({
  page,
  context,
}) => {
  await open(context, page, '/app/projects?page=2');
  await page.getByLabel(/filter projects/i).fill('codice');
  await expect(page).toHaveURL(/\?q=codice$/);
  await expect(count(page)).toHaveText('1–1 of 1 projects');
  await expect(page.getByText('Project 06', { exact: true })).toBeVisible();

  await page.getByLabel(/filter projects/i).fill('');
  await expect(page).toHaveURL(/\/app\/projects$/);

  await page.getByRole('button', { name: 'Shared with me' }).click();
  await page.getByLabel('Filter by tag').click();
  await page.getByRole('option', { name: 'aztec' }).click();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/owner=shared/);
  await expect(page).toHaveURL(/tags=aztec/);
  await expect(count(page)).toHaveText('1–1 of 1 projects');
  await expect(page.getByText('Codex 1', { exact: true })).toBeVisible();

  // A reload keeps the view.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(count(page)).toHaveText('1–1 of 1 projects');

  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page).toHaveURL(/\/app\/projects$/);
  await expect(count(page)).toHaveText('1–20 of 30 projects');
});

test('sorts by title and remembers the page size', async ({
  page,
  context,
}) => {
  await open(context, page, '/app/projects');
  await page.getByRole('combobox', { name: 'Sort by' }).click();
  await page.getByRole('option', { name: 'Title' }).click();
  await expect(page).toHaveURL(/\?sort=title$/);
  await expect(cards(page)).toHaveCount(20);
  const firstTitle = page.getByText(/^(Codex|Project) /).first();
  await expect(firstTitle).toHaveText('Codex 1');

  await page.getByRole('combobox', { name: 'Rows per page:' }).click();
  await page.getByRole('option', { name: '10', exact: true }).click();
  await expect(cards(page)).toHaveCount(10);
  await expect(
    page.getByRole('button', { name: 'Go to page 3' }),
  ).toBeVisible();

  await page.goto('/app/projects', { waitUntil: 'networkidle' });
  await expect(cards(page)).toHaveCount(10);
  await expect(count(page)).toHaveText('1–10 of 30 projects');
});
