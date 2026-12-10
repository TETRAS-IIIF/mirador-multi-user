import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * Creates a manifest of three canvases with the step-by-step wizard: pick
 * media in the library, reorder (button and keyboard), rename, title,
 * preview, create. Every backend call is mocked.
 */
const IMAGES = 'https://images.example.test';
const date = new Date('2024-01-01T00:00:00Z').toISOString();
const media = (id: number, title: string) => ({
  id,
  title,
  description: '',
  hash: `hash${id}`,
  idCreator: mockUser.id,
  origin: 'link',
  metadata: {},
  rights: 'admin',
  created_at: date,
  updated_at: date,
  url: `${IMAGES}/${title}`,
  mediaTypes: 'image',
});

// A 3 × 2 PNG: the wizard reads its size in the browser.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==',
  'base64',
);

test('creates a 3-canvas manifest step by step', async ({ context, page }) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  const json = (body: unknown, status = 200) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await context.route(`${BACKEND_URL}/link-media-group/medias`, (route) =>
    route.fulfill(
      json([media(1, 'p01.png'), media(2, 'p02.png'), media(3, 'p03.png')]),
    ),
  );
  await context.route(`${IMAGES}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  // Steps 4 and 5 ask MMU for the manifest it would build (preview, checks).
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/creation/preview`,
    (route) =>
      route.fulfill(
        json({
          manifest: { type: 'Manifest', items: [] },
          validation: { valid: true, version: 3, issues: [] },
        }),
      ),
  );
  let sent: Record<string, unknown> | null = null;
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/creation`,
    async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill(
        json(
          {
            manifest: { id: 50, hash: 'abc', path: 'Codex.json' },
            rights: 'admin',
          },
          201,
        ),
      );
    },
  );

  await page.goto('/app/manifests', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'SpeedDial tooltip' }).click();
  await page.getByRole('menuitem', { name: 'Create', exact: true }).click();

  // 1. Choose media.
  const wizard = page.getByTestId('manifest-wizard');
  await expect(
    wizard.getByRole('heading', { name: 'Create a manifest' }),
  ).toBeVisible();
  const next = wizard.getByRole('button', { name: 'Next' });
  await expect(next).toBeDisabled();
  for (const title of ['p01.png', 'p02.png', 'p03.png'])
    await wizard.getByRole('checkbox', { name: title }).check();
  await next.click();

  // 2. Order: labels from the file names, reorder by button and keyboard.
  const labels = wizard.getByRole('textbox', { name: 'Canvas label' });
  await expect(labels).toHaveCount(3);
  await expect(labels.nth(0)).toHaveValue('p01');
  await wizard.getByRole('button', { name: 'Move canvas 3 up' }).click();
  await expect(labels.nth(1)).toHaveValue('p03');
  // The drag handle works from the keyboard: Space, arrow, Space.
  await wizard.getByRole('button', { name: 'Drag canvas 1' }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(labels.nth(0)).toHaveValue('p03');
  await expect(labels.nth(1)).toHaveValue('p01');
  await labels.nth(2).fill('Folio 2');
  await next.click();

  // 3. Title.
  await wizard.getByRole('textbox', { name: 'Manifest title' }).fill('Codex');
  await next.click();

  // 4. Preview, in the order chosen.
  await expect(wizard.getByTestId('preview-canvas')).toHaveText([
    '1. p03',
    '2. p01',
    '3. Folio 2',
  ]);
  await next.click();

  // 5. Create.
  await wizard.getByRole('button', { name: 'Create the manifest' }).click();
  await expect(page.getByText('Manifest created')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open in the viewer' }),
  ).toBeVisible();
  await expect(wizard).toHaveCount(0);

  expect(sent).toMatchObject({
    title: 'Codex',
    idCreator: mockUser.id,
    manifestThumbnail: '',
    manifestMedias: [
      {
        label: 'p03',
        media: [{ value: `${IMAGES}/p03.png`, width: 3, height: 2 }],
      },
      {
        label: 'p01',
        media: [{ value: `${IMAGES}/p01.png`, width: 3, height: 2 }],
      },
      {
        label: 'Folio 2',
        media: [{ value: `${IMAGES}/p02.png`, width: 3, height: 2 }],
      },
    ],
  });
  const canvases = (sent as unknown as { manifestMedias: object[] })
    .manifestMedias;
  expect(canvases.every((c) => !('id' in c))).toBe(true);
  backend.expectNone();
});
