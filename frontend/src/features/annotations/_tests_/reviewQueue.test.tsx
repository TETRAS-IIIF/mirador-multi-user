import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configure as configureTestingLibrary,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationSearchRow } from '../../mirador/api/annotationApi';
import { Project } from '../../projects/types/types';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { ReviewItemCrop } from '../components/ReviewItemCrop';
import { DraftReviewDialog } from '../../assistant/components/DraftReviewDialog';

// These tests render the whole page: slow with coverage on CI.
vi.setConfig({ testTimeout: 30_000 });
configureTestingLibrary({ asyncUtilTimeout: 4_000 });

vi.mock('../../projects/hooks/useOpenProject', () => ({
  useOpenProject: () => ({
    openProject: vi.fn(),
    openModalConfirmReopenProject: false,
    setOpenModalConfirmReopenProject: vi.fn(),
    confirmForceOpen: vi.fn(),
    cancelForceOpen: vi.fn(),
  }),
}));
vi.mock('../../assistant/viewerBridge.ts', () => ({
  refreshCanvas: vi.fn(async () => undefined),
  showAnnotation: vi.fn(),
}));
vi.mock('../../assistant/draftsState.ts', () => ({ setShowDrafts: vi.fn() }));

const CANVAS = 'https://example.org/canvas/1';

/** An in-memory localStorage: some test environments (CI) have none. */
const useMemoryStorage = () => {
  let items: Record<string, string> = {};
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (key in items ? items[key] : null),
      setItem: (key: string, value: string) => {
        items[key] = String(value);
      },
      removeItem: (key: string) => {
        delete items[key];
      },
      clear: () => {
        items = {};
      },
    },
  });
};

const draft = (id: string, text: string): AnnotationSearchRow => ({
  id,
  rowId: 1,
  projectId: 7,
  annotationPageId: `${CANVAS}/annotationPage`,
  status: 'draft',
  origin: 'ai',
  batchId: null,
  model: 'claude-opus-5-5',
  editedByHuman: false,
  uncertain: false,
  createdById: 3,
  acceptedById: null,
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
  content: {
    id,
    type: 'Annotation',
    motivation: 'commenting',
    body: [
      { type: 'TextualBody', purpose: 'describing', value: `<p>${text}</p>` },
      { type: 'TextualBody', purpose: 'tagging', value: 'date' },
    ],
    target: `${CANVAS}#xywh=10,10,50,50`,
  },
});

const DRAFTS = [
  draft('d1', 'First draft'),
  draft('d2', 'Second draft'),
  draft('d3', 'Third draft'),
];

type Call = { url: string; method: string; body?: string };
type ReviewAnswer = (ids: string[], action: string) => Promise<Response>;

/** The MMU backend, faked: search, list, review actions, save. */
const stubBackend = (
  answer: ReviewAnswer = async (ids) =>
    Response.json({ results: ids.map((id) => ({ id, ok: true })) }),
) => {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body as string | undefined });
      if (method === 'POST' && url.endsWith('/annotation/review-actions')) {
        const { ids, action } = JSON.parse(String(init?.body));
        return answer(ids, action);
      }
      if (method === 'PATCH') {
        const { content } = JSON.parse(String(init?.body));
        return Response.json({ ...DRAFTS[0], content });
      }
      if (url.includes('/search/facets')) {
        return Response.json({
          creators: [],
          tags: [],
          canvases: [],
          models: [],
          batches: [],
          drafts: DRAFTS.length,
          uncertainDrafts: 0,
        });
      }
      if (url.includes('/annotation/search')) {
        return Response.json({
          items: DRAFTS,
          total: DRAFTS.length,
          page: 0,
          pageSize: 50,
        });
      }
      if (url.includes('/annotation-batch')) return Response.json([]);
      if (url.includes('/annotation?')) return Response.json(DRAFTS);
      return new Response('not found', { status: 404 });
    }),
  );
  return calls;
};

const reviews = (calls: Call[]) =>
  calls
    .filter((c) => c.url.endsWith('/annotation/review-actions'))
    .map((c) => JSON.parse(String(c.body)));

const items = () => screen.queryAllByTestId('review-item');
const focusedText = () =>
  items().find((i) => i.getAttribute('aria-current') === 'true')?.textContent;

/** The annotations page, on its "To review" tab. */
const renderPage = async () => {
  const result = renderWithProviders(
    <MemoryRouter>
      <AnnotationsContent
        userProjects={[{ id: 7, title: 'P7', rights: 'editor' } as Project]}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={() => undefined}
      />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByTestId('review-tab'));
  await waitFor(() => expect(items()).toHaveLength(3));
  return result;
};

const viewer = { store: { getState: () => ({ manifests: {} }) } };

/** The assistant's review of a project's drafts. */
const renderAssistantQueue = async () => {
  renderWithProviders(
    <DraftReviewDialog
      open
      onClose={vi.fn()}
      projectId={7}
      viewer={viewer}
      showDrafts={() => true}
    />,
  );
  await waitFor(() => expect(items()).toHaveLength(3));
};

const press = (key: string) =>
  fireEvent.keyDown(screen.getByTestId('review-list'), { key });

/** Names of the buttons of an item. */
const buttonNames = (item: HTMLElement) =>
  within(item)
    .getAllByRole('button')
    .map((b) => b.textContent);

describe('one review queue', () => {
  beforeEach(() => useMemoryStorage());
  afterEach(() => vi.unstubAllGlobals());

  it('is the same on the annotations page and in the assistant', async () => {
    stubBackend();
    const page = await renderPage();
    const onPage = screen.getByTestId('review-queue');
    expect(within(onPage).getAllByTestId('review-ai-label')).toHaveLength(3);
    expect(
      within(onPage).getAllByTestId('review-ai-label')[0],
    ).toHaveTextContent(/^Suggested by AI \(.+\) · not yet checked$/);
    expect(buttonNames(items()[0])).toEqual([
      'Accept',
      'Edit',
      'Reject',
      'Open in project',
    ]);
    // The key is taught in the tooltip.
    fireEvent.mouseOver(within(items()[0]).getByText('Accept'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Accept (A)');
    page.unmount();

    await renderAssistantQueue();
    const inAssistant = screen.getByTestId('review-queue');
    expect(within(inAssistant).getAllByTestId('review-ai-label')).toHaveLength(
      3,
    );
    expect(
      within(inAssistant).getAllByTestId('review-ai-label')[0],
    ).toHaveTextContent(/^Suggested by AI \(.+\) · not yet checked$/);
    expect(buttonNames(items()[0])).toEqual([
      'Accept',
      'Edit',
      'Reject',
      'Show in viewer',
    ]);
    // Beside the viewer by default; "List only" is remembered.
    expect(screen.getByTestId('review-dock')).toHaveAttribute(
      'data-layout',
      'split',
    );
    fireEvent.click(screen.getByRole('button', { name: 'List only' }));
    expect(screen.getByTestId('review-dock')).toHaveAttribute(
      'data-layout',
      'list',
    );
    expect(window.localStorage.getItem('mmu.reviewQueue.layout')).toBe('list');
  });

  it('moves to the next draft at once, before the server answers', async () => {
    let release: () => void = () => undefined;
    const calls = stubBackend(
      (ids) =>
        new Promise((resolve) => {
          release = () =>
            resolve(
              Response.json({
                results: ids.map((id) => ({ id, ok: true })),
              }),
            );
        }),
    );
    await renderPage();
    expect(focusedText()).toContain('First draft');
    press('a');
    // Gone from the list and the next one focused, the request still running.
    expect(items()).toHaveLength(2);
    expect(focusedText()).toContain('Second draft');
    await waitFor(() =>
      expect(reviews(calls)).toEqual([
        expect.objectContaining({ action: 'accept', ids: ['d1'] }),
      ]),
    );
    // J / K and the arrows move; R asks what was wrong, Enter rejects.
    press('ArrowDown');
    expect(focusedText()).toContain('Third draft');
    press('k');
    expect(focusedText()).toContain('Second draft');
    press('r');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' });
    expect(items()).toHaveLength(1);
    expect(focusedText()).toContain('Third draft');
    release();
    await waitFor(() =>
      expect(reviews(calls).at(-1)).toEqual(
        expect.objectContaining({ action: 'reject', ids: ['d2'] }),
      ),
    );
    release();
  });

  it('shows a failed draft in place with Retry', async () => {
    let fail = true;
    const calls = stubBackend(async (ids) =>
      Response.json({
        results: ids.map((id) =>
          fail
            ? { id, ok: false, status: 409, message: 'changed meanwhile' }
            : { id, ok: true },
        ),
      }),
    );
    await renderPage();
    press('a');
    const failed = await screen.findByTestId('review-item-failed');
    expect(failed).toHaveTextContent('could not be accepted');
    expect(items()).toHaveLength(3);
    fail = false;
    fireEvent.click(within(failed).getByText('Retry'));
    await waitFor(() => expect(reviews(calls)).toHaveLength(2));
    expect(reviews(calls)[1]).toEqual(
      expect.objectContaining({ action: 'accept', ids: ['d1'] }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId('review-item-failed')).toBeNull(),
    );
    expect(items()).toHaveLength(2);
  });

  it('edits the text and tags in a form, JSON under "Advanced"', async () => {
    const calls = stubBackend();
    await renderAssistantQueue();
    press('e');
    const form = await screen.findByTestId('draft-edit');
    expect(
      within(form).getByRole('button', { name: 'Advanced (JSON)' }),
    ).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText('Text'), {
      target: { value: 'Corrected text' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true),
    );
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.url).toContain('/annotation/7/d1');
    const { content } = JSON.parse(String(patch.body));
    expect(content.body[0].value).toBe('<p>Corrected text</p>');
    expect(content.body[1]).toEqual(
      expect.objectContaining({ purpose: 'tagging', value: 'date' }),
    );
    await waitFor(() => expect(screen.queryByTestId('draft-edit')).toBeNull());
  });
});

describe('region crop', () => {
  it('asks the image service for the region', async () => {
    renderWithProviders(
      <ReviewItemCrop
        content={{ target: `${CANVAS}#xywh=100,100,200,200` }}
        resolve={async () => ({
          width: 1000,
          height: 1000,
          isTimeBased: false,
          serviceId: 'https://images.example.org/iiif/page',
        })}
      />,
    );
    const crop = await screen.findByTestId('review-crop');
    const href = crop.querySelector('image')!.getAttribute('href')!;
    expect(href).toMatch(
      /^https:\/\/images\.example\.org\/iiif\/page\/\d+,\d+,\d+,\d+\/!400,400\/0\/default\.jpg$/,
    );
  });

  it('says so when the canvas picture is not found', async () => {
    renderWithProviders(
      <ReviewItemCrop
        content={{ target: CANVAS }}
        resolve={async () => null}
      />,
    );
    expect(await screen.findByTestId('review-crop-missing')).toHaveTextContent(
      'No picture of this region',
    );
  });
});
