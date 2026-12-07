import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';

/**
 * The Media panel moves to a browser window of its own and comes back:
 * styled there, its menus open there, and it works the same.
 */
const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';
const date = new Date('2024-01-01T00:00:00Z').toISOString();
const media = {
  id: 8,
  title: 'Codex plate',
  description: '',
  hash: 'hash',
  idCreator: mockUser.id,
  origin: 'link',
  metadata: {},
  rights: 'admin',
  created_at: date,
  updated_at: date,
  url: 'https://example.org/image.png',
  mediaTypes: 'image',
};

test('the Media panel moves to a window of its own and back', async ({
  page,
  context,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'mmu.sideBar.layout',
      JSON.stringify({ open: true, slots: ['media', null] }),
    ),
  );
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await context.route(`${BACKEND}/link-media-group/medias`, (route) =>
    route.fulfill(json([media])),
  );
  await context.route(`${BACKEND}/link-manifest-group/manifests`, (route) =>
    route.fulfill(json([])),
  );

  await page.goto('/app/my-projects', { waitUntil: 'networkidle' });
  const library = page.getByTestId('media-library');
  await expect(library.getByText('Codex plate')).toBeVisible();

  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page
      .getByRole('button', { name: 'Move Media (1) to a new window' })
      .click(),
  ]);

  // The panel is in the window, styled, and no longer in the bar.
  const moved = popup.getByTestId('media-library');
  await expect(moved.getByText('Codex plate')).toBeVisible();
  await expect(page.getByTestId('media-library')).toHaveCount(0);
  await expect(popup).toHaveTitle('Media (1)');
  await expect(popup.locator('body')).toHaveCSS('margin', '0px');
  await expect(moved.getByRole('button', { name: 'Add' })).toHaveCSS(
    'text-transform',
    'uppercase',
  );

  // Its menus open in the window, and its search works there.
  await moved.getByRole('button', { name: 'Add' }).click();
  await expect(
    popup.getByRole('menuitem', { name: 'Add from a URL' }),
  ).toBeVisible();
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await popup.keyboard.press('Escape');
  await moved.getByPlaceholder('Search media…').fill('nothing like it');
  await expect(moved.getByText('Codex plate')).toHaveCount(0);

  // The strip button brings the window forward instead of reopening it.
  await expect(
    page.getByRole('button', { name: 'Show the Media (1) window' }),
  ).toBeVisible();

  // Back to the bar from the window: same state (the search is kept).
  // The click closes its own window: Playwright reports the click as
  // interrupted, so the window's closing is what is checked.
  await Promise.all([
    popup.waitForEvent('close'),
    popup
      .getByRole('button', { name: 'Move Media (1) back to the side bar' })
      .click()
      .catch(() => undefined),
  ]);
  await expect(page.getByTestId('media-library')).toBeVisible();
  await expect(page.getByPlaceholder('Search media…')).toHaveValue(
    'nothing like it',
  );

  // Closing the window also brings the panel back.
  const [again] = await Promise.all([
    page.waitForEvent('popup'),
    page
      .getByRole('button', { name: 'Move Media (1) to a new window' })
      .click(),
  ]);
  await expect(again.getByTestId('media-library')).toBeVisible();
  await again.close();
  await expect(page.getByTestId('media-library')).toBeVisible();
});
