import { BrowserContext, expect, Locator, Page, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockProjects, mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * Annotations page: the filters and the pagination stay in view while the
 * list scrolls between them. Every backend call is mocked.
 */
const CANVAS = 'https://example.org/iiif/canvas/1';
const date = '2026-11-29T10:00:00.000Z';

const draft = (n: number) => ({
  id: `${CANVAS}/annotation/d${n}`,
  rowId: n,
  projectId: 1,
  annotationPageId: `${CANVAS}/annotationPage`,
  status: 'draft',
  origin: 'ai',
  batchId: null,
  model: null,
  editedByHuman: false,
  uncertain: false,
  createdById: mockUser.id,
  acceptedById: null,
  createdAt: date,
  updatedAt: date,
  content: {
    id: `${CANVAS}/annotation/d${n}`,
    type: 'Annotation',
    motivation: 'commenting',
    body: [
      {
        type: 'TextualBody',
        purpose: 'describing',
        format: 'text/html',
        value: `<p>Draft number ${n}</p>`,
      },
    ],
    target: `${CANVAS}#xywh=10,10,50,50`,
  },
});

/** `count` drafts on the page, out of 500. */
async function mockAnnotations(
  context: BrowserContext,
  page: Page,
  count: number,
) {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  await context.route(
    `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
    (route) =>
      route.fulfill({ json: [{ ...mockProjects[0], rights: 'editor' }] }),
  );
  await context.route(`${BACKEND_URL}/annotation/search/facets`, (route) =>
    route.fulfill({
      json: {
        creators: [],
        tags: [],
        canvases: [],
        models: [],
        batches: [],
        drafts: 500,
        uncertainDrafts: 0,
      },
    }),
  );
  await context.route(`${BACKEND_URL}/annotation/search?*`, (route) =>
    route.fulfill({
      json: {
        items: Array.from({ length: count }, (_, i) => draft(i + 1)),
        total: 500,
        page: 0,
        pageSize: count,
      },
    }),
  );
  return backend;
}

/** Scrolls over `target` with the wheel; the bars must not move. */
async function expectBarsStay(page: Page, target: Locator, bars: Locator[]) {
  const boxes = () => Promise.all(bars.map((bar) => bar.boundingBox()));
  for (const bar of bars) await expect(bar).toBeInViewport({ ratio: 1 });
  const before = await boxes();
  await target.hover();
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 600);
  await expect(target).not.toBeInViewport();
  expect(await boxes()).toEqual(before);
}

// 25 rows are all rendered; 100 are virtualized.
for (const count of [25, 100]) {
  test(`keeps the filters, column headers and pagination in view (${count} rows)`, async ({
    page,
    context,
  }) => {
    const backend = await mockAnnotations(context, page, count);
    await page.goto('/app/annotations');
    const first = page.getByText('Draft number 1', { exact: true });
    await expect(first).toBeVisible();
    const next = page.getByRole('button', { name: 'Go to next page' });

    await expectBarsStay(page, first, [
      page.getByTestId('annotations-header'),
      page.getByRole('columnheader').nth(1),
      next,
    ]);
    // Nothing (the page's round button) covers the pagination.
    await next.click({ trial: true });

    // Same with the side panel open, which narrows the table.
    await page
      .getByText(/^Draft number \d+$/)
      .nth(10)
      .click();
    await expect(page.getByTestId('annotation-detail-panel')).toBeInViewport({
      ratio: 1,
    });
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.click({ trial: true });
    backend.expectNone();
  });
}

test('keeps the filters and pagination in view in the review queue', async ({
  page,
  context,
}) => {
  const backend = await mockAnnotations(context, page, 25);
  await page.goto('/app/annotations?tab=review');
  const first = page.getByText('Draft number 1', { exact: true }).first();
  await expect(first).toBeVisible();
  const next = page.getByRole('button', { name: 'Next page' });

  await expectBarsStay(page, first, [
    page.getByTestId('annotations-header'),
    next,
  ]);
  await next.click({ trial: true });
  backend.expectNone();
});
