import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationSearchRow } from '../../mirador/api/annotationApi';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Project } from '../../projects/types/types';
import { configure as configureTestingLibrary } from '@testing-library/react';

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

const row = (
  id: string,
  patch: Partial<AnnotationSearchRow> = {},
): AnnotationSearchRow => ({
  id,
  rowId: 1,
  projectId: 7,
  annotationPageId: 'https://example.org/canvas/1/annotationPage',
  status: 'published',
  origin: 'human',
  batchId: null,
  model: null,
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
    body: [{ type: 'TextualBody', value: `text of ${id}` }],
    target: 'https://example.org/canvas/1',
  },
  ...patch,
});

const draft = (id: string) =>
  row(id, { status: 'draft', origin: 'ai', model: 'claude-opus-5-5' });

type Call = { url: string; method: string };

const stubBackend = (items: AnnotationSearchRow[]) => {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method });
      if (url.includes('/search/facets')) {
        return Response.json({
          creators: [],
          tags: [],
          canvases: [],
          models: [],
          batches: [],
          drafts: items.filter((i) => i.status === 'draft').length,
          uncertainDrafts: 0,
        });
      }
      if (url.includes('/annotation/search')) {
        return Response.json({
          items,
          total: items.length,
          page: 0,
          pageSize: 50,
        });
      }
      if (method === 'POST' && url.endsWith('/accept')) {
        return Response.json({ status: 'published' });
      }
      if (method === 'DELETE') return Response.json({ deleted: 1 });
      return new Response('not found', { status: 404 });
    }),
  );
  return calls;
};

const renderPage = (rights = 'editor') =>
  renderWithProviders(
    <MemoryRouter>
      <AnnotationsContent
        userProjects={[{ id: 7, title: 'P7', rights } as unknown as Project]}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={() => undefined}
      />
    </MemoryRouter>,
  );

const searches = (calls: Call[]) =>
  calls.filter((c) => c.url.includes('/annotation/search?'));

describe('reviewing drafts on the annotations page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('accepts and rejects a draft from its row, then reloads', async () => {
    const calls = stubBackend([draft('d1'), row('p1')]);
    renderPage();
    await screen.findByText('text of d1');

    // Only the draft has the buttons.
    expect(screen.getAllByRole('button', { name: 'Accept' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.method === 'POST' && c.url.endsWith('/7/d1/accept'),
        ),
      ).toBe(true),
    );
    await waitFor(() => expect(searches(calls).length).toBeGreaterThan(1));

    fireEvent.click(screen.getByRole('button', { name: 'Reject (delete)' }));
    // What was wrong: optional; key 2 picks "Wrong or inaccurate text".
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: '2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject (1)' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'DELETE' && c.url.endsWith('/7/d1?reason=wrong_text'),
        ),
      ).toBe(true),
    );
  }, 20000);

  it('shows no review buttons to readers', async () => {
    stubBackend([draft('d1')]);
    renderPage('reader');
    await screen.findByText('text of d1');
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('accepts the selected drafts only, and asks before rejecting', async () => {
    const calls = stubBackend([draft('d1'), draft('d2'), row('p1')]);
    renderPage();
    // The query cache is shared between tests: wait for this test's rows.
    await screen.findByText('text of d2');

    fireEvent.click(screen.getByLabelText('Select this page'));
    fireEvent.click(screen.getByRole('button', { name: 'Accept (2)' }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'POST' && c.url.endsWith('/accept')),
      ).toHaveLength(2),
    );

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Accept (2)' })).toBeNull(),
    );
    fireEvent.click(screen.getByLabelText('Select this page'));
    fireEvent.click(screen.getByRole('button', { name: 'Reject (2)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Reject 2 drafts?')).toBeTruthy();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject (2)' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2),
    );
    // Two bulk rounds of MUI renders: slower than the default 5 s on CI.
  }, 20000);

  it('"To review" lists drafts, oldest first', async () => {
    const calls = stubBackend([draft('d1')]);
    renderPage();
    await screen.findByText('text of d1');
    fireEvent.click(screen.getByTestId('review-tab'));
    await waitFor(() => {
      const last = searches(calls).at(-1)!.url;
      expect(last).toContain('status=draft');
      expect(last).toContain('order=asc');
    });
  });
});
