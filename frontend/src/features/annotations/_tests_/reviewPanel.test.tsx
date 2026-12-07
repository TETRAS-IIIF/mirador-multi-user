import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationSearchRow } from '../../mirador/api/annotationApi';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Project } from '../../projects/types/types';
import {
  isTyping,
  reviewAction,
  useReviewKeyboard,
} from '../hooks/useReviewKeyboard';
import { useFocusedAnnotation } from '../hooks/useFocusedAnnotation';
import { Annotation } from '../types';
import { configure as configureTestingLibrary } from '@testing-library/react';

// These tests render the whole page: slow with coverage on CI.
vi.setConfig({ testTimeout: 30_000 });
configureTestingLibrary({ asyncUtilTimeout: 4_000 });

const openProject = vi.fn();
vi.mock('../../projects/hooks/useOpenProject', () => ({
  useOpenProject: () => ({
    openProject,
    openModalConfirmReopenProject: false,
    setOpenModalConfirmReopenProject: vi.fn(),
    confirmForceOpen: vi.fn(),
    cancelForceOpen: vi.fn(),
  }),
}));

describe('review shortcuts', () => {
  it('maps keys to actions, never with a modifier', () => {
    const key = (k: string, mods = {}) =>
      reviewAction({
        key: k,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        ...mods,
      });
    expect(key('j')).toBe('next');
    expect(key('ArrowUp')).toBe('previous');
    expect(key('A')).toBe('accept');
    expect(key('r')).toBe('reject');
    expect(key('Escape')).toBe('close');
    expect(key('a', { ctrlKey: true })).toBeNull();
    expect(key('q')).toBeNull();
  });

  it('ignores keys typed in fields and dialogs', () => {
    const input = document.createElement('input');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const inside = document.createElement('span');
    dialog.appendChild(inside);
    expect(isTyping(input)).toBe(true);
    expect(isTyping(inside)).toBe(true);
    expect(isTyping(document.createElement('tr'))).toBe(false);
  });
});

describe('review keys beside the viewer', () => {
  const handlers = () => ({
    next: vi.fn(),
    previous: vi.fn(),
    accept: vi.fn(),
    reject: vi.fn(),
    edit: vi.fn(),
    describe: vi.fn(),
    open: vi.fn(),
    toggleSelect: vi.fn(),
    close: vi.fn(),
  });

  it('keeps a review key from also reaching the viewer, unless the viewer has the focus', () => {
    // The annotation editor listens on the document too (A: new annotation).
    const viewerKeys = vi.fn();
    document.addEventListener('keydown', viewerKeys);
    const viewer = document.createElement('div');
    viewer.id = 'mirador';
    const canvas = document.createElement('div');
    canvas.tabIndex = 0;
    viewer.appendChild(canvas);
    document.body.appendChild(viewer);
    const actions = handlers();
    const { unmount } = renderHook(() => useReviewKeyboard(true, actions));
    try {
      fireEvent.keyDown(document.body, { key: 'a' });
      expect(actions.accept).toHaveBeenCalledTimes(1);
      expect(viewerKeys).not.toHaveBeenCalled();

      fireEvent.keyDown(canvas, { key: 'a' });
      expect(actions.accept).toHaveBeenCalledTimes(1);
      expect(viewerKeys).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
      viewer.remove();
      document.removeEventListener('keydown', viewerKeys);
    }
  });

  it('leaves arrows to a select list or a divider that has the focus', () => {
    const divider = document.createElement('div');
    divider.setAttribute('role', 'separator');
    expect(isTyping(divider)).toBe(true);
    const select = document.createElement('div');
    select.setAttribute('role', 'combobox');
    expect(isTyping(select)).toBe(true);
  });
});

describe('moving through the results', () => {
  const annos = (...ids: string[]) =>
    ids.map((id) => ({ id, projectId: 1 }) as Annotation);

  it('goes to the next page at the end of one, and back', () => {
    const setPage = vi.fn();
    const { result, rerender } = renderHook(
      ({ items, page }) =>
        useFocusedAnnotation(items, { page, pageSize: 2, total: 3, setPage }),
      { initialProps: { items: annos('a', 'b'), page: 0 } },
    );
    act(() => result.current.focus('b'));
    expect(result.current.position).toEqual({ index: 1, total: 3 });
    act(() => result.current.next());
    expect(setPage).toHaveBeenCalledWith(1);
    rerender({ items: annos('c'), page: 1 });
    expect(result.current.focusedId).toBe('c');
    expect(result.current.position).toEqual({ index: 2, total: 3 });
    act(() => result.current.previous());
    expect(setPage).toHaveBeenLastCalledWith(0);
    rerender({ items: annos('a', 'b'), page: 0 });
    expect(result.current.focusedId).toBe('b');
  });

  it('moves on after an action, whether the row stays or goes', () => {
    const { result, rerender } = renderHook(
      ({ items }) =>
        useFocusedAnnotation(items, {
          page: 0,
          pageSize: 10,
          total: items.length,
          setPage: vi.fn(),
        }),
      { initialProps: { items: annos('a', 'b', 'c') } },
    );
    act(() => result.current.focus('a'));
    // Accepted in "All": still listed, focus goes to the next one.
    act(() => result.current.moveOnAfterChange());
    rerender({ items: annos('a', 'b', 'c') });
    expect(result.current.focusedId).toBe('b');
    // Rejected: gone, the next one takes its place.
    act(() => result.current.moveOnAfterChange());
    rerender({ items: annos('a', 'c') });
    expect(result.current.focusedId).toBe('c');
    // Last one gone: nothing left to show.
    act(() => result.current.focus('c'));
    act(() => result.current.moveOnAfterChange());
    rerender({ items: annos() });
    expect(result.current.focusedId).toBeNull();
  });
});

const row = (
  id: string,
  patch: Partial<AnnotationSearchRow> = {},
): AnnotationSearchRow => ({
  id,
  rowId: 1,
  projectId: 7,
  annotationPageId: 'https://example.org/canvas/1/annotationPage',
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
      { type: 'TextualBody', value: `text of ${id}` },
      ...(id === 'p1'
        ? [{ purpose: 'assessing', value: 'Uncertain: the date' }]
        : []),
    ],
    target: 'https://example.org/canvas/1',
  },
  ...patch,
});

describe('side panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  const setup = () => {
    const calls: { url: string; method: string; body?: string }[] = [];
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
            drafts: 2,
            uncertainDrafts: 1,
          });
        }
        if (url.includes('/annotation/search')) {
          return Response.json({
            items: [row('p1'), row('p2')],
            total: 2,
            page: 0,
            pageSize: 50,
          });
        }
        if (url.endsWith('/accept')) return Response.json({});
        // Manifest fetches of the region preview.
        return new Response('{}', { status: 404 });
      }),
    );
    renderWithProviders(
      <MemoryRouter>
        <AnnotationsContent
          userProjects={[
            { id: 7, title: 'Seven', rights: 'editor' } as unknown as Project,
          ]}
          setSelectedProjectId={() => undefined}
          handleSetMiradorState={() => undefined}
          showProjects={() => undefined}
        />
      </MemoryRouter>,
    );
    return calls;
  };

  it('opens on a row click and is driven by the keyboard', async () => {
    const calls = setup();
    // Shared query cache: wait for this test's rows.
    const first = await screen.findByText('text of p1');
    fireEvent.click(first.closest('tr')!);

    const panel = await screen.findByTestId('annotation-detail-panel');
    expect(within(panel).getByText('1 / 2')).toBeTruthy();
    expect(within(panel).getByTestId('panel-uncertainty').textContent).toBe(
      'the date',
    );
    // A click on the row no longer selects it.
    expect(screen.queryByText(/selected/)).toBeNull();

    fireEvent.keyDown(document.body, { key: 'j' });
    await waitFor(() => expect(within(panel).getByText('2 / 2')).toBeTruthy());

    fireEvent.keyDown(document.body, { key: 'a' });
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.url.endsWith('/review-actions') &&
            c.body ===
              JSON.stringify({ projectId: 7, action: 'accept', ids: ['p2'] }),
        ),
      ).toBe(true),
    );

    fireEvent.keyDown(document.body, { key: 'o' });
    expect(openProject).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      undefined,
      false,
      'https://example.org/canvas/1',
    );

    fireEvent.keyDown(document.body, { key: 'x' });
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());

    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByTestId('annotation-detail-panel')).toBeNull(),
    );
  }, 20000);

  it('ignores shortcuts typed in the search box', async () => {
    const calls = setup();
    const first = await screen.findByText('text of p1');
    fireEvent.click(first.closest('tr')!);
    await screen.findByTestId('annotation-detail-panel');

    const searchBox = screen.getByLabelText('Search...');
    fireEvent.keyDown(searchBox, { key: 'a' });
    expect(calls.some((c) => c.url.endsWith('/review-actions'))).toBe(false);
  });
});
