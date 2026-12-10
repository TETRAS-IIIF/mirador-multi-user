import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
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

type Call = { url: string; method: string; body?: string };

/** The undo toast with this message (earlier tests leave theirs). */
const undoToast = (message: string) =>
  waitFor(() => {
    const found = screen
      .getAllByTestId('undo-toast')
      .find((e) => e.textContent?.includes(message));
    expect(found).toBeTruthy();
    return found!;
  });

/** Review actions sent to the bulk route, in order. */
const sent = (calls: Call[]) =>
  calls
    .filter((c) => c.url.endsWith('/annotation/review-actions'))
    .map((c) => JSON.parse(String(c.body)));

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

const stubBackend = (items: AnnotationSearchRow[]) => {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body as string | undefined });
      if (method === 'POST' && url.endsWith('/annotation/review-actions')) {
        const { ids } = JSON.parse(String(init?.body));
        return Response.json({
          results: ids.map((id: string) => ({ id, ok: true })),
        });
      }
      if (url.includes('/search/facets')) {
        return Response.json({
          creators: [],
          tags: [],
          canvases: [],
          models: [],
          batches: [],
          drafts: 0,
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
      if (method === 'DELETE') return Response.json({ deleted: 1 });
      return new Response('not found', { status: 404 });
    }),
  );
  return calls;
};

// Project 7: the user edits it. Project 8: the user can only read it.
const renderPage = () =>
  renderWithProviders(
    <MemoryRouter>
      {/* The undo toasts. */}
      <Toaster />
      <AnnotationsContent
        userProjects={[
          { id: 7, title: 'P7', rights: 'editor' } as unknown as Project,
          { id: 8, title: 'P8', rights: 'reader' } as unknown as Project,
        ]}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={() => undefined}
      />
    </MemoryRouter>,
  );

const deletes = (calls: Call[]) =>
  sent(calls).filter((body) => body.action === 'delete');

/** Selects the whole page and clicks "Delete selected". */
const askToDelete = async () => {
  // The query cache is shared between tests: wait for this test's rows.
  await screen.findByText('text of x3');
  fireEvent.click(screen.getByLabelText('Select this page'));
  const button = screen.getByLabelText('Delete selected');
  fireEvent.click(button.querySelector('button') ?? button);
  return screen.findByTestId('confirm-bulk-delete');
};

describe('deleting selected annotations', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    toast.remove();
  });

  it('asks first, says what will be deleted and kept, and Cancel deletes nothing', async () => {
    const calls = stubBackend([
      row('x1'),
      row('x2'),
      row('x3', { projectId: 8 }),
    ]);
    renderPage();
    const dialog = await askToDelete();
    expect(within(dialog).getByText('Delete 2 annotations?')).toBeTruthy();
    expect(dialog.textContent).toContain('They are in 1 project.');
    expect(dialog.textContent).toContain('You can undo it for a few seconds.');
    expect(dialog.textContent).toContain(
      '1 selected annotation is in a project you can only read: it will be kept.',
    );
    // Nothing deleted while the dialog asks.
    expect(deletes(calls)).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByTestId('confirm-bulk-delete')).toBeNull(),
    );
    expect(deletes(calls)).toHaveLength(0);
  }, 20000);

  it('deletes the annotations of editable projects once confirmed', async () => {
    const calls = stubBackend([
      row('x1'),
      row('x2'),
      row('x3', { projectId: 8 }),
    ]);
    renderPage();
    const dialog = await askToDelete();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete 2 annotations' }),
    );
    // One request for the project, read-only ones left out.
    await waitFor(() =>
      expect(deletes(calls)).toEqual([
        { projectId: 7, action: 'delete', ids: ['x1', 'x2'] },
      ]),
    );
    // Undo restores them.
    const shown = await undoToast('2 annotations deleted');
    // The toast is not in the accessibility tree until shown: by text.
    fireEvent.click(within(shown).getByText('Undo'));
    await waitFor(() =>
      expect(sent(calls).at(-1)).toEqual({
        projectId: 7,
        action: 'restore',
        ids: ['x1', 'x2'],
      }),
    );
  }, 20000);
});
