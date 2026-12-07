import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * The wizard's "Check" step opens the manifest MMU would build in a
 * read-only viewer, and the last step lists its IIIF issues. Every backend
 * call is mocked; nothing is created or saved.
 */
const IMAGES = 'https://images.example.test';
const date = new Date('2024-01-01T00:00:00Z').toISOString();

// A 3 × 2 PNG: the wizard reads its size in the browser.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==',
  'base64',
);

const MANIFEST_ID = 'https://files.example.test/abc/Codex.json/';
const built = {
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: MANIFEST_ID,
  type: 'Manifest',
  label: { en: ['Codex'] },
  items: [
    {
      id: `${MANIFEST_ID}/canvas/1`,
      type: 'Canvas',
      width: 3,
      height: 2,
      label: { en: ['p01'] },
      items: [
        {
          id: `${MANIFEST_ID}/canvas/1/annotation-page/1`,
          type: 'AnnotationPage',
          items: [
            {
              id: `${MANIFEST_ID}/canvas/1/annotation/1`,
              type: 'Annotation',
              motivation: 'painting',
              target: `${MANIFEST_ID}/canvas/1`,
              body: {
                id: `${IMAGES}/p01.png`,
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

test('previews the manifest being created in a read-only viewer', async ({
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
  await context.route(`${BACKEND_URL}/link-media-group/medias`, (route) =>
    route.fulfill(
      json([
        {
          id: 1,
          title: 'p01.png',
          description: '',
          hash: 'hash1',
          idCreator: mockUser.id,
          origin: 'link',
          metadata: {},
          rights: 'admin',
          created_at: date,
          updated_at: date,
          url: `${IMAGES}/p01.png`,
          mediaTypes: 'image',
        },
      ]),
    ),
  );
  await context.route(`${IMAGES}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  const previews: Record<string, unknown>[] = [];
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/creation/preview`,
    (route) => {
      previews.push(route.request().postDataJSON());
      return route.fulfill(
        json({
          manifest: built,
          validation: {
            valid: true,
            version: 3,
            issues: [
              {
                severity: 'warning',
                code: 'id-not-http',
                path: '/items/0/id',
                message: 'The "id" of canvas 1 should be an http(s) URI.',
                params: { field: 'id' },
              },
            ],
          },
        }),
      );
    },
  );
  // Nothing may be created or saved from the preview.
  let created = false;
  await context.route(
    `${BACKEND_URL}/link-manifest-group/manifest/creation`,
    (route) => {
      created = true;
      return route.fulfill(json({}, 500));
    },
  );

  await page.goto('/app/manifests', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'SpeedDial tooltip' }).click();
  await page.getByRole('menuitem', { name: 'Create', exact: true }).click();

  const wizard = page.getByTestId('manifest-wizard');
  const next = wizard.getByRole('button', { name: 'Next' });
  await wizard.getByRole('checkbox', { name: 'p01.png' }).check();
  await next.click();
  await next.click();
  await wizard.getByRole('textbox', { name: 'Manifest title' }).fill('Codex');
  await next.click();

  // 4. Check: the preview opens Mirador on the JSON MMU built.
  const preview = wizard.getByRole('button', { name: 'Preview' });
  await expect(preview).toBeEnabled();
  expect(previews[0]).toMatchObject({
    title: 'Codex',
    manifestThumbnail: '',
    manifestMedias: [
      {
        label: 'p01',
        media: [{ value: `${IMAGES}/p01.png`, width: 3, height: 2 }],
      },
    ],
  });
  await preview.click();
  const dialog = page.getByRole('dialog', { name: 'Preview of the manifest' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Read only: nothing is saved')).toBeVisible();
  const viewer = dialog.getByTestId('manifest-preview-viewer');
  await expect(viewer.locator('.mirador-viewer')).toBeVisible();
  await expect(viewer.getByText('Codex').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close the preview' }).click();
  await expect(dialog).toHaveCount(0);

  // 5. Create: the checks, listed in plain words; creating stays possible.
  await next.click();
  await expect(
    wizard.getByText(
      'Valid IIIF Presentation 3 manifest, with things to improve.',
    ),
  ).toBeVisible();
  await expect(
    wizard.getByText('"id" should be a web address (http or https).'),
  ).toBeVisible();
  await expect(
    wizard.getByRole('button', { name: 'Create the manifest' }),
  ).toBeEnabled();

  expect(created).toBe(false);
  backend.expectNone();
});
