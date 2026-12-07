import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  configure as configureTestingLibrary,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { FILTERS_OPEN_KEY } from '../components/AnnotationFilters';
import { Project } from '../../projects/types/types';
import {
  registerNavigator,
  reviewBatchOnPage,
  runPageAction,
} from '../../assistant/uiBridge.ts';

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

const projects = [
  { id: 7, title: 'Project 7', rights: 'editor' },
] as unknown as Project[];

const stubFetch = () => {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const body = url.includes('/annotation/search/facets')
        ? {
            creators: ['alice'],
            tags: ['boat'],
            canvases: [],
            models: [],
            batches: [],
            drafts: 0,
            uncertainDrafts: 0,
          }
        : { items: [], total: 0, page: 0, pageSize: 50 };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  return calls;
};

const renderPage = () =>
  renderWithProviders(
    <MemoryRouter>
      <AnnotationsContent
        userProjects={projects}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={() => undefined}
      />
    </MemoryRouter>,
  );

const toggle = () => screen.getByTestId('annotation-filters-toggle');
const chips = () =>
  screen.queryAllByTestId('annotation-filter-chip').map((c) => c.textContent);

/** Sets filters the way the assistant does (set_page_filters). */
const assistantSets = (filters: Record<string, unknown>) =>
  act(async () => {
    await runPageAction('set_page_filters', {
      page: 'annotations',
      ...filters,
    });
  });

/** An in-memory localStorage: some test environments (CI) have none. */
const memoryStorage = () => {
  let items: Record<string, string> = {};
  return {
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
  };
};
const useStorage = (storage: unknown) =>
  Object.defineProperty(window, 'localStorage', {
    value: storage,
    configurable: true,
  });

describe('collapsible annotation filters', () => {
  let unregister: () => void = () => undefined;
  beforeEach(() => {
    useStorage(memoryStorage());
    unregister = registerNavigator({
      goToPage: () => undefined,
      currentPage: () => 'annotations',
    });
  });
  afterEach(() => {
    unregister();
    vi.unstubAllGlobals();
  });

  it('is folded by default to the search field and the toggle', async () => {
    stubFetch();
    renderPage();
    await screen.findByText('No annotation found.');

    expect(screen.getByLabelText('Search...')).toBeTruthy();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().textContent).toBe('Filters');
    expect(screen.queryByLabelText('Status')).toBeNull();
    expect(screen.queryByLabelText('By creator')).toBeNull();
    // The assistant's "show me" still finds the filters.
    expect(
      document.querySelector('[data-assistant-control="annotation-filters"]'),
    ).toBeTruthy();
  });

  it('unfolds the full panel and remembers the choice', async () => {
    stubFetch();
    const { unmount } = renderPage();
    await screen.findByText('No annotation found.');

    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('Hide filters');
    expect(await screen.findByLabelText('Status')).toBeTruthy();
    expect(screen.getByLabelText('By creator')).toBeTruthy();
    expect(localStorage.getItem(FILTERS_OPEN_KEY)).toBe('true');
    unmount();

    // Shown unfolded next time.
    renderPage();
    await screen.findByText('No annotation found.');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Status')).toBeTruthy();

    fireEvent.click(toggle());
    expect(localStorage.getItem(FILTERS_OPEN_KEY)).toBe('false');
    await waitFor(() => expect(screen.queryByLabelText('Status')).toBeNull());
  });

  it('works when the storage is blocked', async () => {
    stubFetch();
    const blocked = () => {
      throw new Error('blocked');
    };
    useStorage({ ...memoryStorage(), getItem: blocked, setItem: blocked });
    renderPage();
    await screen.findByText('No annotation found.');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the filters the assistant sets as chips, while folded', async () => {
    const calls = stubFetch();
    renderPage();
    await screen.findByText('No annotation found.');
    expect(chips()).toEqual([]);

    await assistantSets({
      project_ids: [7],
      status: 'draft',
      origin: 'ai',
      uncertain: true,
      tags: ['boat'],
    });

    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(chips()).toEqual([
      'Status: Draft',
      'Origin: Assistant',
      'Uncertain only',
      'Project: Project 7',
      'Tag: boat',
    ]);
    expect(screen.getByText('5 active filter(s)')).toBeTruthy();
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.includes('/annotation/search?') &&
            c.includes('status=draft') &&
            c.includes('tag=boat'),
        ),
      ).toBe(true),
    );
  });

  it('lets the assistant open the "Check carefully" drafts', async () => {
    const calls = stubFetch();
    renderPage();
    await screen.findByText('No annotation found.');
    await assistantSets({ status: 'draft', confidence: 'check' });
    expect(chips()).toEqual([
      'Status: Draft',
      'AI confidence: Check carefully',
    ]);
    await waitFor(() => {
      const last = calls.filter((c) => c.includes('/annotation/search?')).pop();
      expect(last).toContain('confidence=low');
      expect(last).toContain('confidence=medium');
      expect(last).not.toContain('confidence=high');
    });
    // The level itself works too; anything else clears the filter.
    await assistantSets({ status: 'draft', confidence: 'high' });
    expect(chips()).toEqual([
      'Status: Draft',
      'AI confidence: Looks confident',
    ]);
    await assistantSets({ status: 'draft', confidence: 'maybe' });
    expect(chips()).toEqual(['Status: Draft']);
    // The review queue is shown, with the tab the assistant can point at.
    expect(
      document.querySelector('[data-assistant-target="review.open"]'),
    ).toBeTruthy();
  });

  it('clears one filter when its chip is removed', async () => {
    const calls = stubFetch();
    renderPage();
    await screen.findByText('No annotation found.');
    await assistantSets({ status: 'draft', tags: ['boat', 'sea'] });
    expect(chips()).toEqual(['Status: Draft', 'Tag: boat', 'Tag: sea']);

    const boat = screen
      .getAllByTestId('annotation-filter-chip')
      .find((c) => c.textContent === 'Tag: boat')!;
    fireEvent.click(within(boat).getByTestId('CancelIcon'));

    expect(chips()).toEqual(['Status: Draft', 'Tag: sea']);
    await waitFor(() => {
      const last = calls.filter((c) => c.includes('/annotation/search?')).pop();
      expect(last).toContain('tag=sea');
      expect(last).not.toContain('tag=boat');
      expect(last).toContain('status=draft');
    });

    const status = screen
      .getAllByTestId('annotation-filter-chip')
      .find((c) => c.textContent === 'Status: Draft')!;
    fireEvent.click(within(status).getByTestId('CancelIcon'));
    expect(chips()).toEqual(['Tag: sea']);
    expect(screen.getByText('1 active filter(s)')).toBeTruthy();
  });

  it('shows a batch opened for review as a removable chip', async () => {
    const calls = stubFetch();
    renderPage();
    await screen.findByText('No annotation found.');
    // What a job card or a publish plan sends (reviewBatchOnPage).
    await act(async () => {
      await reviewBatchOnPage(7, 12, true);
    });
    expect(chips()).toEqual([
      'Status: Draft',
      'Uncertain only',
      'Project: Project 7',
      'Run: #12',
    ]);
    await waitFor(() => {
      const last = calls.filter((c) => c.includes('/annotation/search?')).pop();
      expect(last).toContain('batchId=12');
      expect(last).toContain('status=draft');
      expect(last).toContain('uncertain=true');
    });

    const batch = screen
      .getAllByTestId('annotation-filter-chip')
      .find((c) => c.textContent === 'Run: #12')!;
    fireEvent.click(within(batch).getByTestId('CancelIcon'));
    expect(chips()).toEqual([
      'Status: Draft',
      'Uncertain only',
      'Project: Project 7',
    ]);
    await waitFor(() => {
      const last = calls.filter((c) => c.includes('/annotation/search?')).pop();
      expect(last).not.toContain('batchId=');
    });
  });

  it('shows no chips once unfolded: the controls show the values', async () => {
    stubFetch();
    renderPage();
    await screen.findByText('No annotation found.');
    await assistantSets({ status: 'draft' });
    expect(chips()).toEqual(['Status: Draft']);

    fireEvent.click(toggle());
    expect(chips()).toEqual([]);
    expect(screen.getByText('1 active filter(s)')).toBeTruthy();
  });
});
