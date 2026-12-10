import { expect, Page, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * Media and Manifests side panes: a click on a thumbnail copies the link, a
 * double-click opens the preview. Every backend call is mocked.
 */
const FILES = 'https://files.example.test';
const IMAGE = `${FILES}/p01.png`;
const MANIFEST = `${FILES}/codex.json`;
const date = '2024-01-01T00:00:00Z';
const item = {
  description: '',
  idCreator: mockUser.id,
  origin: 'link',
  metadata: {},
  rights: 'admin',
  created_at: date,
  updated_at: date,
};

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==',
  'base64',
);

const manifest = {
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: MANIFEST,
  type: 'Manifest',
  label: { en: ['Codex'] },
  items: [
    {
      id: `${MANIFEST}/canvas/1`,
      type: 'Canvas',
      width: 3,
      height: 2,
      items: [
        {
          id: `${MANIFEST}/canvas/1/page`,
          type: 'AnnotationPage',
          items: [
            {
              id: `${MANIFEST}/canvas/1/annotation`,
              type: 'Annotation',
              motivation: 'painting',
              target: `${MANIFEST}/canvas/1`,
              body: {
                id: IMAGE,
                type: 'Image',
                format: 'image/png',
                width: 3,
                height: 2,
              },
            },
          ],
        },
      ],
    },
  ],
};

/** The clipboard, read by pasting it in the pane's search field. */
const expectClipboard = async (page: Page, search: string, text: string) => {
  const field = page.getByPlaceholder(search);
  await field.fill('');
  await field.press('ControlOrMeta+v');
  await expect(field).toHaveValue(text);
  await field.fill('');
};

test('copies on a click on a thumbnail, previews on a double-click', async ({
  context,
  page,
  browserName,
}) => {
  // Headless Chromium refuses the clipboard unless it is granted.
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  await context.route(`${BACKEND_URL}/link-media-group/medias`, (route) =>
    route.fulfill({
      json: [
        {
          ...item,
          id: 1,
          title: 'p01.png',
          hash: 'hash1',
          url: IMAGE,
          mediaTypes: 'image',
        },
      ],
    }),
  );
  await context.route(`${BACKEND_URL}/link-manifest-group/manifests`, (route) =>
    route.fulfill({
      json: [{ ...item, id: 2, title: 'Codex', path: MANIFEST }],
    }),
  );
  await context.route(`${FILES}/**`, (route) =>
    route.request().url().includes('.json')
      ? route.fulfill({
          json: manifest,
          headers: { 'access-control-allow-origin': '*' },
        })
      : route.fulfill({ contentType: 'image/png', body: PNG }),
  );
  const copied = page.getByText('path copied to clipboard');

  await page.goto('/app/my-projects', { waitUntil: 'networkidle' });

  // Media: double-click previews and copies nothing, click copies.
  await page.getByRole('button', { name: 'Open the media' }).click();
  const media = page.getByTestId('media-library');
  await media.getByTestId('library-thumbnail').dblclick();
  await expect(page.getByRole('img', { name: 'p01.png' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(copied).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).last().click();
  await media.getByTestId('library-thumbnail').click();
  await expect(copied).toBeVisible();
  await expectClipboard(page, 'Search media…', IMAGE);
  // The next message must be the manifest's.
  await expect(copied).toHaveCount(0);

  // Manifests: the preview is the read-only viewer.
  await page.getByRole('button', { name: 'Open the manifests' }).click();
  const manifests = page.getByTestId('manifest-library');
  await manifests.getByTestId('library-thumbnail').dblclick();
  const dialog = page.getByRole('dialog', { name: 'Preview of the manifest' });
  await expect(dialog.locator('.mirador-viewer')).toBeVisible();
  await expect(dialog.getByText('Codex').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close the preview' }).click();
  await expect(dialog).toHaveCount(0);
  await manifests.getByTestId('library-thumbnail').click();
  await expect(copied).toBeVisible();
  await expectClipboard(page, 'Search manifests…', MANIFEST);

  backend.expectNone();
});
