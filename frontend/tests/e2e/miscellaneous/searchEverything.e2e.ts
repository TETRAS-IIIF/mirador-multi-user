import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { mockSettings } from '../helpers/settings';

const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';
const date = new Date('2024-01-01T00:00:00Z').toISOString();
const media = {
  id: 8,
  title: 'Harbour at dawn',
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

test('Ctrl+K searches everything and Enter opens the result', async ({
  page,
  context,
}) => {
  const backend = await mockLogin(context, page, {
    withTermsValidated: true,
  });
  await mockAppRoutes(context);
  await mockSettings(context);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await context.route(`${BACKEND}/link-media-group/medias`, (route) =>
    route.fulfill(json([media])),
  );
  // The search box also asks the server for matching annotations.
  await context.route(
    (url) => url.pathname.endsWith('/annotation/search'),
    (route) =>
      route.fulfill(json({ items: [], total: 0, page: 0, pageSize: 5 })),
  );

  await page.goto('/app/projects', { waitUntil: 'networkidle' });
  await expect(
    page.getByText('Mon Premier Projet', { exact: true }),
  ).toBeVisible();
  // The field is visible at the top of the side menu, with its shortcut.
  await expect(
    page.getByRole('button', {
      name: 'Search projects, manifests, media, annotations, actions…',
    }),
  ).toBeVisible();
  await expect(page.getByTestId('top-bar-search')).toContainText('Search');

  await page.keyboard.press('ControlOrMeta+k');
  const field = page.getByRole('combobox', {
    name: 'Search projects, manifests, media, annotations, actions…',
  });
  await expect(field).toBeFocused();
  await field.fill('harbour');
  await expect(
    page
      .getByRole('group', { name: 'Media' })
      .getByRole('option', { name: /Harbour at dawn/ }),
  ).toBeVisible();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/\/app\/media$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Harbour at dawn').first()).toBeVisible();
  backend.expectNone();
});
