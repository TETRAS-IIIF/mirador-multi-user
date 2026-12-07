import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * The metadata table of the Manifests page: two cells edited with the
 * keyboard, each row saved on its own with the metadata API. Every backend
 * call is mocked.
 */
const date = new Date('2024-01-01T00:00:00Z').toISOString();
const manifestRow = (id: number, title: string, origin: string) => ({
  id,
  title,
  description: '',
  hash: `hash${id}`,
  path: `${title}.json`,
  idCreator: mockUser.id,
  origin,
  metadata: {},
  rights: 'admin',
  created_at: date,
  updated_at: date,
  personalOwnerGroupId: 1,
});

test('edits metadata in the table and saves each row', async ({
  context,
  page,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await context.route(`${BACKEND_URL}/link-manifest-group/manifests`, (route) =>
    route.fulfill(
      json([
        manifestRow(61, 'Codex A', 'create'),
        manifestRow(62, 'Codex B', 'link'),
      ]),
    ),
  );
  await context.route(
    `${BACKEND_URL}/link-metadata-format-group/${mockUser.id}`,
    (route) =>
      route.fulfill(
        json([
          {
            id: 1,
            title: 'Dublin Core',
            creatorId: mockUser.id,
            metadata: [
              { term: 'subject', label: 'Subject' },
              { term: 'language', label: 'Language' },
            ],
          },
        ]),
      ),
  );
  await context.route(`${BACKEND_URL}/metadata/manifest/61`, (route) =>
    route.fulfill(
      json([{ title: 'Dublin Core', metadata: { subject: 'Maps' } }]),
    ),
  );
  await context.route(`${BACKEND_URL}/metadata/manifest/62`, (route) =>
    route.fulfill(json([])),
  );
  const saved: unknown[] = [];
  await context.route(`${BACKEND_URL}/metadata`, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    saved.push(route.request().postDataJSON());
    return route.fulfill(json({}));
  });

  await page.goto('/app/manifests', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Table view' }).click();
  const table = page.getByRole('grid', { name: 'Metadata table' });
  await expect(table.getByText('Maps')).toBeVisible();
  await expect(
    page.getByText('the metadata is also written into the IIIF manifest'),
  ).toBeVisible();

  // Codex A, Language: double click, type, Enter.
  await table
    .getByRole('gridcell', { name: 'Codex A, Language' })
    .dblclick();
  await page.keyboard.type('nah');
  await page.keyboard.press('Enter');
  // Enter went down to Codex B, Language; ArrowLeft to its Subject.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('Astronomy');
  await page.keyboard.press('Tab');

  await expect(page.getByText('2 rows not saved yet')).toBeVisible();
  const unsaved = table.locator('[data-unsaved="true"]');
  await expect(unsaved).toHaveCount(2);

  await page.getByRole('button', { name: 'Save Codex A' }).click();
  await expect(page.getByTestId('metadata-row-61')).toContainText('Saved ✓');
  await page.getByRole('button', { name: 'Save Codex B' }).click();
  await expect(page.getByTestId('metadata-row-62')).toContainText('Saved ✓');
  await expect(unsaved).toHaveCount(0);

  expect(saved).toEqual([
    {
      objectTypes: 'manifest',
      objectId: 61,
      metadataFormatTitle: 'Dublin Core',
      metadata: { subject: 'Maps', language: 'nah' },
      ownerId: mockUser.id,
    },
    {
      objectTypes: 'manifest',
      objectId: 62,
      metadataFormatTitle: 'Dublin Core',
      metadata: { subject: 'Astronomy' },
      ownerId: mockUser.id,
    },
  ]);

  backend.expectNone();
});
