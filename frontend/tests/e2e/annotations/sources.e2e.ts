import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockProjects, mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * Annotations page: a draft the assistant wrote from web pages shows its
 * sources as links. Every backend call is mocked.
 */
const CANVAS = 'https://example.org/iiif/canvas/1';
const ID = `${CANVAS}/annotation/s1`;
const date = '2026-12-14T10:00:00.000Z';

const source = (id: string, label?: string) => ({
  id,
  type: 'Text',
  format: 'text/html',
  purpose: 'linking',
  ...(label ? { label } : {}),
});

const draft = {
  id: ID,
  rowId: 1,
  projectId: 1,
  annotationPageId: `${CANVAS}/annotationPage`,
  status: 'draft',
  origin: 'ai',
  batchId: null,
  model: 'claude-opus-5-5',
  editedByHuman: false,
  uncertain: false,
  hasSources: true,
  createdById: mockUser.id,
  acceptedById: null,
  createdAt: date,
  updatedAt: date,
  content: {
    id: ID,
    type: 'Annotation',
    motivation: 'commenting',
    body: [
      {
        type: 'TextualBody',
        purpose: 'describing',
        format: 'text/html',
        value: '<p>Coat of arms of Paris</p>',
      },
      source('https://www.wikidata.org/wiki/Q90', 'Paris - Wikidata'),
      source('https://www.example.org/heraldry'),
    ],
    target: `${CANVAS}#xywh=10,10,50,50`,
  },
};

test('a draft with web sources shows them as links', async ({
  page,
  context,
}) => {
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
        canvases: [CANVAS],
        models: ['claude-opus-5-5'],
        batches: [],
        drafts: 1,
        uncertainDrafts: 0,
      },
    }),
  );
  const searches: string[] = [];
  await context.route(`${BACKEND_URL}/annotation/search?*`, (route) => {
    searches.push(route.request().url());
    route.fulfill({
      json: { items: [draft], total: 1, page: 0, pageSize: 50 },
    });
  });

  await page.goto('/app/annotations?sources=1');
  const text = page.getByText('Coat of arms of Paris', { exact: true });
  await expect(text).toBeVisible();
  expect(searches.some((url) => url.includes('hasSources=true'))).toBe(true);
  await expect(page.getByTestId('sources-icon')).toBeVisible();

  await text.click();
  const sources = page.getByTestId('panel-sources');
  await expect(sources).toBeVisible();
  const wikidata = sources.getByRole('link', { name: 'Paris - Wikidata' });
  await expect(wikidata).toHaveAttribute(
    'href',
    'https://www.wikidata.org/wiki/Q90',
  );
  await expect(wikidata).toHaveAttribute('target', '_blank');
  await expect(wikidata).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(
    sources.getByRole('link', { name: 'example.org' }),
  ).toHaveAttribute('href', 'https://www.example.org/heraldry');
  backend.expectNone();
});
