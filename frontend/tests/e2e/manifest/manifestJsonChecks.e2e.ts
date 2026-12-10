import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * The Advanced (JSON) tab of a stored manifest's edit dialog: MMU's IIIF
 * check is listed under the editor, an issue opens its place in the tree,
 * an edit refused by MMU (MANIFEST_VALIDATION=reject) lists why, and
 * "Preview" opens the JSON in a read-only viewer. Every backend call is
 * mocked.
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

test('checks the JSON of a stored manifest as it is edited', async ({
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
  const missingLabel = {
    severity: 'error',
    code: 'missing-label',
    path: '/items/1/label/en/0',
    message: 'Canvas 2 has no "label".',
  };
  const checked: unknown[] = [];
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/validate`,
    (route) => {
      checked.push(route.request().postDataJSON().json);
      return route.fulfill(
        json({ valid: false, version: 3, issues: [missingLabel] }),
      );
    },
  );
  // reject mode: the edit is refused with the issues.
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/updateJson`,
    (route) =>
      route.fulfill(
        json(
          {
            statusCode: 400,
            message: 'The manifest is not valid IIIF: …',
            validation: { valid: false, version: 3, issues: [missingLabel] },
          },
          400,
        ),
      ),
  );

  await page.goto('/app/manifests', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Edit manifest' }).click();
  const hidden = { includeHidden: true };
  await page.getByRole('tab', hidden).filter({ hasText: 'Advanced' }).click();

  const checks = page.getByTestId('manifest-checks');
  await expect(checks).toContainText(
    'This is not a valid IIIF Presentation 3 manifest',
  );
  await expect(checks).toContainText('Canvas 2 › label.en.0');
  expect(checked[0]).toEqual(stored);

  // The issue opens the tree at its place and edits the value.
  await checks.getByRole('button', hidden).filter({ hasText: 'title' }).click();
  const input = page.locator('textarea.jer-input-text');
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('p02');
  await input.fill('Folio 2');
  await input.press('Enter');

  // Refused by MMU: the toast says why, not a generic failure.
  await expect(
    page.getByText('The manifest was not saved: it is not valid IIIF.'),
  ).toBeVisible();

  // Preview: the JSON shown, in a read-only viewer.
  await page.getByRole('button', { ...hidden, name: 'Preview' }).click();
  const dialog = page.getByRole('dialog', { name: 'Preview of the manifest' });
  await expect(dialog.locator('.mirador-viewer')).toBeVisible();
  await expect(dialog.getByText('Codex').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close the preview' }).click();
  await expect(dialog).toHaveCount(0);

  backend.expectNone();
});
