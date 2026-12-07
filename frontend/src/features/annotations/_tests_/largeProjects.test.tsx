import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import {
  act,
  configure as configureTestingLibrary,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { useEffect } from 'react';
import {
  MemoryRouter,
  type NavigateFunction,
  useNavigate,
} from 'react-router-dom';
import i18n from '../../translation/i18n';
import {
  AnnotationTable,
  VIRTUALIZE_ABOVE,
} from '../components/AnnotationTable';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Annotation } from '../types';
import { Project } from '../../projects/types/types';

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

const projects = [
  { id: 7, title: 'Project 7', rights: 'admin' } as unknown as Project,
];

const annotationsOf = (count: number): Annotation[] =>
  Array.from(
    { length: count },
    (_, i) =>
      ({
        id: `https://ex.org/anno/${i}`,
        type: 'Annotation',
        body: { type: 'TextualBody', value: `Annotation ${i}` },
        target: 'https://ex.org/canvas/1',
        projectId: 7,
        mmu: { status: 'draft' },
      }) as unknown as Annotation,
  );

/** The table's scrolling box is 600 px high (happy-dom lays nothing out). */
const VIEW_HEIGHT = 600;

const tableClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

const renderTable = (
  annotations: Annotation[],
  props: Partial<Parameters<typeof AnnotationTable>[0]> = {},
) => {
  const table = (extra: typeof props) => (
    <QueryClientProvider client={tableClient}>
      <I18nextProvider i18n={i18n}>
        <AnnotationTable
          annotations={annotations}
          total={annotations.length}
          page={0}
          pageSize={200}
          onPageChange={vi.fn()}
          onPageSizeChange={vi.fn()}
          sort={{ column: 'date', direction: 'desc' }}
          onSort={vi.fn()}
          isAllSelected={false}
          isIndeterminate={false}
          loading={false}
          onEdit={vi.fn()}
          onProjectClick={vi.fn()}
          onToggleSelect={vi.fn()}
          onToggleSelectAll={vi.fn()}
          searchQuery=""
          selected={new Set()}
          userProjects={projects}
          onAccept={vi.fn()}
          onReject={vi.fn()}
          {...props}
          {...extra}
        />
      </I18nextProvider>
    </QueryClientProvider>
  );
  const view = render(table({}));
  return {
    ...view,
    rerenderWith: (extra: typeof props) => view.rerender(table(extra)),
  };
};

describe('annotation table on large pages', () => {
  beforeEach(() => {
    // Canvas names: none known.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('null', { status: 404 })),
    );
    // Each row measures 64 px.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === 'annotation-row' ? 64 : 0;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === 'annotation-table-scroll'
          ? VIEW_HEIGHT
          : 0;
      },
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders only the rows in view out of 500', () => {
    renderTable(annotationsOf(500));
    const rendered = screen.getAllByTestId('annotation-row').length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(40);
    // The rows not rendered keep their room: the scrollbar is right.
    expect(screen.getByTestId('rows-below')).toBeInTheDocument();
  });

  it('renders every row of a short page, as before', () => {
    renderTable(annotationsOf(VIRTUALIZE_ABOVE));
    expect(screen.getAllByTestId('annotation-row')).toHaveLength(
      VIRTUALIZE_ABOVE,
    );
    expect(screen.queryByTestId('rows-below')).toBeNull();
  });

  it('brings the focused row (J/K) into view, and selects a row', async () => {
    // The scrolling box scrolls as a browser's does.
    let scrolledTo = 0;
    vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockImplementation(
      () => scrolledTo,
    );
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(
      () => 64 * 500,
    );
    // (happy-dom has no scrollTo.)
    Object.defineProperty(Element.prototype, 'scrollTo', {
      configurable: true,
      value(this: Element, options?: ScrollToOptions | number) {
        const top = typeof options === 'object' ? options.top : undefined;
        if (top === undefined) return;
        scrolledTo = top;
        this.dispatchEvent(new Event('scroll'));
      },
    });
    onTestFinished(() => {
      delete (Element.prototype as { scrollTo?: unknown }).scrollTo;
    });
    const annotations = annotationsOf(500);
    const onToggleSelect = vi.fn();
    const { rerenderWith } = renderTable(annotations, { onToggleSelect });
    expect(
      screen
        .getAllByTestId('annotation-row')
        .some((row) => row.textContent?.includes('Annotation 400')),
    ).toBe(false);

    rerenderWith({ focusedId: 'https://ex.org/anno/400' });
    // The table scrolls to the row.
    await waitFor(() =>
      expect(scrolledTo).toBeGreaterThan(64 * 400 - VIEW_HEIGHT),
    );
    const focused = await waitFor(() => {
      const row = screen
        .getAllByTestId('annotation-row')
        .find((r) => r.getAttribute('aria-current') === 'true');
      expect(row).toBeDefined();
      return row!;
    });
    expect(focused).toHaveTextContent('Annotation 400');
    expect(focused).toHaveAttribute('data-index', '400');

    fireEvent.click(within(focused).getByRole('checkbox'));
    expect(onToggleSelect).toHaveBeenCalledWith('https://ex.org/anno/400');
  });
});

// --- Requests on page and sort changes -------------------------------------

const stubFetch = () => {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const body = url.includes('/annotation/search/facets')
        ? {
            creators: [],
            tags: [],
            canvases: [],
            models: [],
            batches: [],
            drafts: 0,
            uncertainDrafts: 0,
          }
        : url.includes('/annotation/search?')
          ? { items: [], total: 500, page: 0, pageSize: 50 }
          : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  return calls;
};

const nav: { navigate: NavigateFunction } = { navigate: () => undefined };
function Navigator() {
  const navigate = useNavigate();
  useEffect(() => {
    nav.navigate = navigate;
  });
  return null;
}

describe('annotations page requests', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not reload the facets when only the page or the sort changes', async () => {
    const calls = stubFetch();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/app/annotations']}>
            <AnnotationsContent
              userProjects={projects}
              setSelectedProjectId={() => undefined}
              handleSetMiradorState={() => undefined}
              showProjects={() => undefined}
            />
            <Navigator />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );
    const count = (part: string) =>
      calls.filter((c) => c.includes(part)).length;
    const searches = () => count('/annotation/search?');
    const facets = () => count('/annotation/search/facets');
    await waitFor(() => expect(searches()).toBe(1));
    await waitFor(() => expect(facets()).toBe(1));

    // Page 2, page 3, then a sort: three searches, no facets.
    for (const query of ['page=2', 'page=3', 'sort=creator&order=asc']) {
      const before = searches();
      act(() => nav.navigate(`/app/annotations?${query}`));
      await waitFor(() => expect(searches()).toBe(before + 1));
    }
    // Let any late request show up.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(searches()).toBe(4);
    expect(facets()).toBe(1);

    // The facets cover the whole library, not the results: a filter
    // doesn't reload them either.
    act(() => nav.navigate('/app/annotations?creator=alice'));
    await waitFor(() => expect(searches()).toBe(5));
    expect(facets()).toBe(1);
  });
});
