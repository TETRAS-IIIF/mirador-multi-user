import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * Media library: select two media, "Create manifest from selection", and the
 * wizard opens at step 2 with one canvas per media, in the list's order.
 * Every backend call is mocked.
 */
const IMAGES = 'https://images.example.test';
const media = (id: number, title: string, updated: string) => ({
  id,
  title,
  description: '',
  hash: `hash${id}`,
  idCreator: mockUser.id,
  origin: 'link',
  metadata: {},
  rights: 'admin',
  created_at: updated,
  updated_at: updated,
  url: `${IMAGES}/${title}`,
  mediaTypes: 'image',
});

// A 3 × 2 PNG: the wizard reads its size in the browser.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==',
  'base64',
);

test('builds a manifest from two selected media', async ({ context, page }) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  await context.route(`${BACKEND_URL}/link-media-group/medias`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      // Newest first in the list: p02, p01, p03.
      body: JSON.stringify([
        media(1, 'p01.png', '2024-01-02T00:00:00Z'),
        media(2, 'p02.png', '2024-01-03T00:00:00Z'),
        media(3, 'p03.png', '2024-01-01T00:00:00Z'),
      ]),
    }),
  );
  await context.route(`${IMAGES}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );

  await page.goto('/app/media', { waitUntil: 'networkidle' });
  await page.getByRole('checkbox', { name: 'Select p01.png' }).check();
  await page.getByRole('checkbox', { name: 'Select p02.png' }).check();
  await expect(page.getByText('2 media selected')).toBeVisible();
  await page
    .getByRole('button', { name: 'Create manifest from selection' })
    .click();

  await expect(page).toHaveURL(/\/app\/manifests/);
  const wizard = page.getByTestId('manifest-wizard');
  const labels = wizard.getByRole('textbox', { name: 'Canvas label' });
  await expect(labels).toHaveCount(2);
  await expect(labels.nth(0)).toHaveValue('p02');
  await expect(labels.nth(1)).toHaveValue('p01');
  backend.expectNone();
});

test('deletes selected media at once and brings them back with Undo', async ({
  context,
  page,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  await context.route(`${BACKEND_URL}/link-media-group/medias`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        media(1, 'p01.png', '2024-01-02T00:00:00Z'),
        media(2, 'p02.png', '2024-01-03T00:00:00Z'),
      ]),
    }),
  );
  await context.route(`${IMAGES}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  const calls: string[] = [];
  await context.route(
    `${BACKEND_URL}/link-media-group/media/1{,/restore}`,
    (route) => {
      calls.push(
        `${route.request().method()} ${new URL(route.request().url()).pathname}`,
      );
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 1 }),
      });
    },
  );

  await page.goto('/app/media', { waitUntil: 'networkidle' });
  await page.getByRole('checkbox', { name: 'Select p01.png' }).check();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  // No confirmation: the media leaves the list, an Undo toast appears.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('checkbox', { name: 'Select p01.png' }),
  ).toHaveCount(0);
  const toast = page.getByTestId('undo-toast');
  await expect(toast).toContainText('1 media deleted');
  await toast.getByRole('button', { name: 'Undo' }).click();

  await expect(page.getByText('1 media restored')).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Select p01.png' }),
  ).toBeVisible();
  expect(calls).toEqual([
    'DELETE /link-media-group/media/1',
    'POST /link-media-group/media/1/restore',
  ]);
  backend.expectNone();
});

test('removes a tag from a media with its chip, and Undo puts it back', async ({
  context,
  page,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  await context.route(`${BACKEND_URL}/link-media-group/medias`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          ...media(1, 'p01.png', '2024-01-02T00:00:00Z'),
          tags: ['Codex', 'vol1'],
        },
      ]),
    }),
  );
  await context.route(`${IMAGES}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  const sent: unknown[] = [];
  await context.route(`${BACKEND_URL}/link-media-group/media`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 1 }),
    });
  });

  await page.goto('/app/media', { waitUntil: 'networkidle' });
  const tags = page.getByLabel('Tags');
  await expect(tags).toContainText('Codex');
  await page
    .getByRole('img', { name: 'Remove the tag "Codex" from p01.png' })
    .click();

  await expect(tags).not.toContainText('Codex');
  await expect(tags).toContainText('vol1');
  const toast = page.getByTestId('undo-toast');
  await expect(toast).toContainText('Tag "Codex" removed from 1 media');
  await toast.getByRole('button', { name: 'Undo' }).click();

  await expect(tags).toContainText('Codex');
  expect(sent).toEqual([
    { id: 1, tags: ['vol1'] },
    { id: 1, tags: ['Codex', 'vol1'] },
  ]);
  backend.expectNone();
});
