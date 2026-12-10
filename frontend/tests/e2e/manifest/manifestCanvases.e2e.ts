import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * Reorders the canvases of a stored manifest in its edit dialog ("Canvases"
 * tab) and saves: the manifest JSON sent keeps every canvas, with its id, in
 * the new order. Every backend call is mocked.
 */
const IMAGES = 'https://images.example.test';
const date = new Date('2024-01-01T00:00:00Z').toISOString();
const BASE = 'https://files.example.test/canvhash/Codex.json';

// A 3 × 2 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==',
  'base64',
);

const canvas = (n: number) => ({
  id: `${BASE}/canvas/${n}`,
  type: 'Canvas',
  width: 3,
  height: 2,
  label: { en: [`p0${n}`] },
  items: [
    {
      id: `${BASE}/canvas/${n}/annotation-page/1`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${BASE}/canvas/${n}/annotation/1`,
          type: 'Annotation',
          motivation: 'painting',
          target: `${BASE}/canvas/${n}`,
          body: {
            id: `${IMAGES}/p0${n}.png`,
            type: 'Image',
            format: 'image/png',
            width: 3,
            height: 2,
          },
        },
      ],
    },
  ],
});

const stored = {
  '@context': 'https://iiif.io/api/presentation/3/context.json',
  id: `${BASE}/`,
  type: 'Manifest',
  label: { en: ['Codex'] },
  items: [canvas(1), canvas(2)],
};

const manifestRow = {
  id: 50,
  title: 'Codex',
  description: '',
  hash: 'canvhash',
  path: 'Codex.json',
  idCreator: mockUser.id,
  origin: 'create',
  metadata: {},
  rights: 'admin',
  created_at: date,
  updated_at: date,
  personalOwnerGroupId: 1,
};

test('reorders the canvases of a stored manifest and saves them', async ({
  context,
  page,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  const json = (body: unknown, status = 200) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await context.route(`${BACKEND_URL}/link-manifest-group/manifests`, (route) =>
    route.fulfill(json([manifestRow])),
  );
  // Calls of the edit dialog that this test does not look at.
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/50`,
    (route) => route.fulfill(json([])),
  );
  await context.route(`${BACKEND_URL}/metadata/manifest/50`, (route) =>
    route.fulfill(json([])),
  );
  await context.route(
    `${BACKEND_URL}/link-metadata-format-group/${mockUser.id}`,
    (route) => route.fulfill(json([])),
  );
  await context.route('**/canvhash/Codex.json', (route) =>
    route.fulfill(json(stored)),
  );
  await context.route(`${IMAGES}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  let sent: { manifestId: number; json: typeof stored } | null = null;
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/updateJson`,
    async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill(json({ message: 'JSON file replaced successfully' }));
    },
  );

  await page.goto('/app/manifests', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Edit manifest' }).click();
  // When the instance has the assistant, the edit dialog opens in the page
  // column and the page is marked aria-hidden around it: roles are looked
  // up with includeHidden.
  const hidden = { includeHidden: true };
  // The tab's accessible name is its tooltip: find it by its text.
  await page.getByRole('tab', hidden).filter({ hasText: 'Canvases' }).click();

  const labels = page.getByRole('textbox', { ...hidden, name: 'Canvas label' });
  await expect(labels).toHaveCount(2);
  await expect(labels.nth(0)).toHaveValue('p01');
  const save = page.getByRole('button', { ...hidden, name: 'Save canvases' });
  await expect(save).toBeDisabled();

  await page
    .getByRole('button', { ...hidden, name: 'Move canvas 2 up' })
    .click();
  await expect(labels.nth(0)).toHaveValue('p02');
  await save.click();
  await expect(page.getByText('All changes saved ✓')).toBeVisible();

  expect(sent).not.toBeNull();
  const body = sent as unknown as { manifestId: number; json: typeof stored };
  expect(body.manifestId).toBe(50);
  expect(body.json.items.map((c) => c.id)).toEqual([
    `${BASE}/canvas/2`,
    `${BASE}/canvas/1`,
  ]);
  // The canvases themselves are sent as stored.
  expect(body.json.items[0]).toEqual(canvas(2));
  expect(body.json.label).toEqual(stored.label);
  backend.expectNone();
});
