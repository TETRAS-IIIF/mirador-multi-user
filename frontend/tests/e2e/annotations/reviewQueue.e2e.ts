import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockProjects, mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * The review queue of the annotations page ("To review"), with the backend
 * mocked: six assistant drafts, three reviewed with the buttons and three
 * with the keys.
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
  model: 'claude-opus-5-5',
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

test('review six drafts: three with the buttons, three with the keys', async ({
  page,
  context,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  // The user may review the drafts of the project.
  await context.route(
    `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
    (route) => route.fulfill(json([{ ...mockProjects[0], rights: 'editor' }])),
  );

  let drafts = [1, 2, 3, 4, 5, 6].map(draft);
  const decisions: { action: string; ids: string[] }[] = [];
  await context.route(`${BACKEND_URL}/annotation/search/facets`, (route) =>
    route.fulfill(
      json({
        creators: [],
        tags: [],
        canvases: [],
        models: [],
        batches: [],
        drafts: drafts.length,
        uncertainDrafts: 0,
      }),
    ),
  );
  await context.route(`${BACKEND_URL}/annotation/search?*`, (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const items = status === 'draft' ? drafts : [];
    return route.fulfill(
      json({ items, total: items.length, page: 0, pageSize: 50 }),
    );
  });
  await context.route(
    `${BACKEND_URL}/annotation/review-actions`,
    async (route) => {
      const { action, ids } = route.request().postDataJSON();
      decisions.push({ action, ids });
      drafts = drafts.filter((d) => !ids.includes(d.id));
      return route.fulfill(
        json({ results: ids.map((id: string) => ({ id, ok: true })) }),
      );
    },
  );

  await page.goto('/app/my-projects');
  await page
    .getByRole('button', { name: 'Annotations', exact: true })
    .first()
    .click();
  await page.getByTestId('review-tab').click();

  const queue = page.getByTestId('review-queue');
  const items = queue.getByTestId('review-item');
  const focused = queue.locator(
    '[data-testid="review-item"][aria-current="true"]',
  );
  await expect(items).toHaveCount(6);
  await expect(queue.getByTestId('review-ai-label').first()).toHaveText(
    'Suggested by AI (claude-opus-5-5) · not yet checked',
  );
  await expect(focused).toContainText('Draft number 1');

  // With the buttons: accept, reject (no reason), accept.
  await focused.getByRole('button', { name: 'Accept' }).click();
  await expect(focused).toContainText('Draft number 2');
  await focused.getByRole('button', { name: 'Reject' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Reject (1)' })
    .click();
  await expect(focused).toContainText('Draft number 3');
  await focused.getByRole('button', { name: 'Accept' }).click();
  await expect(focused).toContainText('Draft number 4');

  // With the keys: A, R then Enter, A.
  await page.keyboard.press('a');
  await expect(focused).toContainText('Draft number 5');
  await page.keyboard.press('r');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(focused).toContainText('Draft number 6');
  await page.keyboard.press('a');

  await expect(
    queue.getByText(/Drafts written by the assistant wait here/),
  ).toBeVisible();
  const id = (n: number) => `${CANVAS}/annotation/d${n}`;
  await expect
    .poll(() => decisions)
    .toEqual([
      { action: 'accept', ids: [id(1)] },
      { action: 'reject', ids: [id(2)] },
      { action: 'accept', ids: [id(3)] },
      { action: 'accept', ids: [id(4)] },
      { action: 'reject', ids: [id(5)] },
      { action: 'accept', ids: [id(6)] },
    ]);
  backend.expectNone();
});

test('a shared review queue URL opens the same filtered queue', async ({
  page,
  context,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await context.route(
    `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
    (route) => route.fulfill(json([{ ...mockProjects[0], rights: 'editor' }])),
  );
  await context.route(`${BACKEND_URL}/annotation/search/facets`, (route) =>
    route.fulfill(
      json({
        creators: [],
        tags: [],
        canvases: [],
        models: [],
        batches: [],
        drafts: 3,
        uncertainDrafts: 1,
      }),
    ),
  );
  // Batch 12's uncertain drafts: d2 only; anything else: d1 and d3.
  const searches: URLSearchParams[] = [];
  await context.route(`${BACKEND_URL}/annotation/search?*`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    searches.push(params);
    const filtered =
      params.get('status') === 'draft' &&
      params.getAll('batchId').join() === '12' &&
      params.get('uncertain') === 'true';
    const items = filtered ? [draft(2)] : [draft(1), draft(3)];
    return route.fulfill(
      json({ items, total: items.length, page: 0, pageSize: 50 }),
    );
  });

  await page.goto('/app/annotations?tab=review&batch=12&uncertain=1');

  await expect(page.getByTestId('review-tab')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const items = page.getByTestId('review-queue').getByTestId('review-item');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('Draft number 2');
  expect(searches.at(-1)?.get('sort')).toBe('confidence');
  // The address is left as shared.
  await expect(page).toHaveURL(
    /\/app\/annotations\?tab=review&batch=12&uncertain=1$/,
  );
  backend.expectNone();
});
