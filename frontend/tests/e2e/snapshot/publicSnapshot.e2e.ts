import { expect, test } from '@playwright/test';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

// The public page of a published snapshot reads it from the backend
// (GET /snapshots/:hash), at the same URL shared links have always had.
// The backend is mocked: nothing here depends on the stack's data.
const HASH = 'e2e0public0snapshot0hash0000000000000000';
const LINK = `/mirador/${HASH}/workspace.json`;

test.describe('Public snapshot page', () => {
  test.beforeEach(async ({ page }) => {
    await mockSettings(page, { ALLOW_PUBLISH: 'true' });
  });

  test('an old /mirador/<hash>/workspace.json link loads from the backend', async ({
    page,
  }) => {
    const requested: string[] = [];
    await page.route(`${BACKEND_URL}/snapshots/*`, (route) => {
      requested.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ generated_at: 1, workspace: {} }),
      });
    });

    await page.goto(LINK);

    // Once in production; twice on the dev server (React strict mode).
    await expect.poll(() => requested.length).toBeGreaterThan(0);
    expect(new Set(requested)).toEqual(
      new Set([`${BACKEND_URL}/snapshots/${HASH}`]),
    );
    await expect(page.locator('#mirador')).toBeAttached();
    await expect(page.getByRole('status')).toHaveCount(0);
  });

  test('says when the snapshot is not available', async ({ page }) => {
    await page.route(`${BACKEND_URL}/snapshots/*`, (route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'Snapshot not found',
          statusCode: 404,
        }),
      }),
    );

    await page.goto(LINK);

    await expect(page.getByRole('status')).toHaveText(
      /no longer available|n'est plus disponible/,
    );
  });
});
