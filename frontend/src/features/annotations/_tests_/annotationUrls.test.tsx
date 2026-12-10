import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  configure as configureTestingLibrary,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import dayjs from 'dayjs';
import { useEffect } from 'react';
import {
  MemoryRouter,
  type NavigateFunction,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import {
  annotationSearchToParams,
  annotationsUrl,
  parseAnnotationSearch,
} from '../annotationSearchUrl';
import { EMPTY_FILTERS } from '../hooks/useAnnotationSearch';
import { AnnotationsContent } from '../components/AnnotationsContent';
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

const parse = (query: string) =>
  parseAnnotationSearch(new URLSearchParams(query));

describe('annotation search in the URL', () => {
  it('reads every filter, the sort, the page and the tab', () => {
    const state = parse(
      'tab=review&q=boat&project=7&project=8&creator=alice&tag=a&tag=b' +
        '&canvas=https%3A%2F%2Fex.org%2Fc1&batch=12&origin=ai&uncertain=1' +
        '&confidence=check&from=2026-11-01&to=2026-11-30' +
        '&sort=date&order=asc&page=3&size=100',
    );
    expect(state.tab).toBe('review');
    expect(state.filters).toMatchObject({
      q: 'boat',
      projectIds: ['7', '8'],
      creators: ['alice'],
      tags: ['a', 'b'],
      canvases: ['https://ex.org/c1'],
      batchIds: ['12'],
      status: 'draft',
      origin: 'ai',
      uncertain: true,
      confidence: 'check',
    });
    expect(state.filters.dateFrom?.format('YYYY-MM-DD')).toBe('2026-11-01');
    expect(state.filters.dateTo?.format('YYYY-MM-DD')).toBe('2026-11-30');
    expect(state.sort).toEqual({ column: 'date', direction: 'asc' });
    expect(state.page).toBe(2);
    expect(state.pageSize).toBe(100);
  });

  it('falls back to the defaults on missing or unknown values', () => {
    const state = parse(
      'tab=nope&project=abc&origin=robot&confidence=x&from=yesterday' +
        '&sort=evil&page=-4&size=7',
    );
    expect(state.tab).toBe('all');
    expect(state.filters).toEqual(EMPTY_FILTERS);
    expect(state.sort).toEqual({ column: 'date', direction: 'desc' });
    expect(state.page).toBe(0);
    expect(state.pageSize).toBe(50);
    // The review queue opens on "Check carefully" first.
    expect(parse('tab=review').sort).toEqual({
      column: 'confidence',
      direction: 'asc',
    });
    expect(parse('status=draft').tab).toBe('review');
    expect(parse('tab=runs').tab).toBe('runs');
  });

  it('writes only what differs from the defaults, and reads it back', () => {
    expect(annotationsUrl()).toBe('/app/annotations');
    expect(annotationsUrl({ tab: 'review' })).toBe(
      '/app/annotations?tab=review',
    );
    const state = parse('');
    state.filters = {
      ...state.filters,
      q: 'red boat',
      tags: ['a,b'],
      status: 'draft',
      dateFrom: dayjs('2026-11-01T15:00'),
    };
    state.page = 1;
    const query = annotationSearchToParams(state).toString();
    expect(query).toBe(
      'tab=review&q=red+boat&tag=a%2Cb&from=2026-11-01' +
        '&sort=date&order=desc&page=2',
    );
    const back = parse(query);
    expect(back.tab).toBe('review');
    expect(back.filters.q).toBe('red boat');
    expect(back.filters.tags).toEqual(['a,b']);
    expect(back.sort).toEqual({ column: 'date', direction: 'desc' });
    expect(back.page).toBe(1);
  });
});

const projects = [
  { id: 7, title: 'Project 7', rights: 'admin' } as unknown as Project,
];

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
          ? { items: [], total: 0, page: 0, pageSize: 50 }
          : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  return calls;
};

/** The router's address, and a way to go back, for the tests. */
const router: { location: string; navigate: NavigateFunction } = {
  location: '',
  navigate: () => undefined,
};
function Location() {
  const current = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    router.location = `${current.pathname}${current.search}`;
    router.navigate = navigate;
  });
  return null;
}

const renderPage = (url: string) =>
  renderWithProviders(
    <MemoryRouter initialEntries={[url]}>
      <AnnotationsContent
        userProjects={projects}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={() => undefined}
      />
      <Location />
    </MemoryRouter>,
  );

const searches = (calls: string[]) =>
  calls
    .filter((c) => c.includes('/annotation/search?'))
    .map((c) => new URLSearchParams(c.split('?')[1]));
const lastSearch = (calls: string[]) => searches(calls).at(-1)!;

describe('Annotations page and its URL', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows what a shared URL says: tab, filters, sort and page', async () => {
    const calls = stubFetch();
    renderPage(
      '/app/annotations?tab=review&batch=12&uncertain=1&q=boat&page=2',
    );
    await waitFor(() => expect(searches(calls).length).toBeGreaterThan(0));
    const params = lastSearch(calls);
    expect(params.get('status')).toBe('draft');
    expect(params.getAll('batchId')).toEqual(['12']);
    expect(params.get('uncertain')).toBe('true');
    expect(params.get('q')).toBe('boat');
    expect(params.get('page')).toBe('1');
    expect(params.get('sort')).toBe('confidence');
    expect(params.get('order')).toBe('asc');
    expect(screen.getByTestId('review-tab').getAttribute('aria-selected')).toBe(
      'true',
    );
    // Opening it doesn't rewrite it.
    expect(router.location).toBe(
      '/app/annotations?tab=review&batch=12&uncertain=1&q=boat&page=2',
    );
  });

  it('writes a tab change to the URL, and back restores the list', async () => {
    const calls = stubFetch();
    renderPage('/app/annotations?tag=boat');
    await waitFor(() => expect(searches(calls).length).toBeGreaterThan(0));

    fireEvent.click(screen.getByTestId('review-tab'));
    await waitFor(() =>
      expect(router.location).toBe('/app/annotations?tab=review&tag=boat'),
    );
    await waitFor(() => expect(lastSearch(calls).get('status')).toBe('draft'));

    act(() => router.navigate(-1));
    await waitFor(() =>
      expect(router.location).toBe('/app/annotations?tag=boat'),
    );
    await waitFor(() => expect(lastSearch(calls).get('status')).toBeNull());
    expect(lastSearch(calls).getAll('tag')).toEqual(['boat']);
    expect(screen.getByTestId('review-tab').getAttribute('aria-selected')).toBe(
      'false',
    );
  });

  it('writes the search text once typing pauses, without a history entry', async () => {
    const calls = stubFetch();
    renderPage('/app/annotations?tab=review');
    await waitFor(() => expect(searches(calls).length).toBeGreaterThan(0));
    // A discrete change first: one history entry.
    fireEvent.click(screen.getByRole('tab', { name: /All/ }));
    await waitFor(() => expect(router.location).toBe('/app/annotations'));

    const box = screen.getByRole('textbox', { name: /search/i });
    fireEvent.change(box, { target: { value: 'red' } });
    fireEvent.change(box, { target: { value: 'red boat' } });
    // The box answers at once; the URL and the server once typing pauses.
    expect((box as HTMLInputElement).value).toBe('red boat');
    await waitFor(() =>
      expect(router.location).toBe('/app/annotations?q=red+boat'),
    );
    await waitFor(() => expect(lastSearch(calls).get('q')).toBe('red boat'));
    expect(searches(calls).some((p) => p.get('q') === 'red')).toBe(false);

    // Typing replaced the entry: back goes to the review tab.
    act(() => router.navigate(-1));
    await waitFor(() =>
      expect(router.location).toBe('/app/annotations?tab=review'),
    );
    await waitFor(() => expect((box as HTMLInputElement).value).toBe(''));
  });
});
