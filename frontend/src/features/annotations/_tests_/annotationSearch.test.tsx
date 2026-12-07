import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import dayjs from 'dayjs';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import {
  AnnotationSearchRow,
  searchQueryString,
} from '../../mirador/api/annotationApi';
import {
  countActiveFilters,
  EMPTY_FILTERS,
  toSearchParams,
  toTableAnnotation,
} from '../hooks/useAnnotationSearch';
import { toContent } from '../annotationUtils';
import { AnnotationOriginCell } from '../components/AnnotationOriginCell';
import { AnnotationTableRow } from '../components/AnnotationTableRow';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Project } from '../../projects/types/types';
import { configure as configureTestingLibrary } from '@testing-library/react';

// These tests render the whole page: slow with coverage on CI.
vi.setConfig({ testTimeout: 30_000 });
configureTestingLibrary({ asyncUtilTimeout: 4_000 });

// Opening a project is not what these tests are about.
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
  patch: Partial<AnnotationSearchRow> = {},
): AnnotationSearchRow => ({
  id: 'https://example.org/anno/1',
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
    id: 'https://example.org/anno/1',
    type: 'Annotation',
    motivation: 'commenting',
    creator: 'alice',
    body: [{ type: 'TextualBody', value: '<p>A red boat</p>' }],
    target: 'https://example.org/canvas/1#xywh=0,0,10,10',
    'mmu:version': '4',
  },
  ...patch,
});

describe('search parameters', () => {
  it('repeats list values and leaves empty ones out', () => {
    const qs = searchQueryString({
      tags: ['a,b', 'c'],
      projectIds: [1, 2],
      q: '',
      uncertain: true,
      page: 0,
    });
    const params = new URLSearchParams(qs);
    expect(params.getAll('tag')).toEqual(['a,b', 'c']);
    expect(params.getAll('projectId')).toEqual(['1', '2']);
    expect(params.has('q')).toBe(false);
    expect(params.get('uncertain')).toBe('true');
    expect(params.get('page')).toBe('0');
  });

  it('turns the filters into whole local days and numbers', () => {
    const params = toSearchParams(
      {
        ...EMPTY_FILTERS,
        q: '  boat ',
        projectIds: ['7'],
        batchIds: ['12'],
        status: 'draft',
        dateFrom: dayjs('2026-11-01T15:00'),
        dateTo: dayjs('2026-11-30T08:00'),
      },
      { column: 'date', direction: 'desc' },
      2,
      50,
    );
    expect(params).toMatchObject({
      q: 'boat',
      projectIds: [7],
      batchIds: [12],
      status: 'draft',
      origin: undefined,
      page: 2,
      pageSize: 50,
    });
    expect(params.dateFrom).toBe(
      dayjs('2026-11-01').startOf('day').toISOString(),
    );
    expect(params.dateTo).toBe(dayjs('2026-11-30').endOf('day').toISOString());
  });

  it('counts filters set, the search text apart', () => {
    expect(countActiveFilters({ ...EMPTY_FILTERS, q: 'x' })).toBe(0);
    expect(
      countActiveFilters({ ...EMPTY_FILTERS, uncertain: true, tags: ['a'] }),
    ).toBe(2);
  });
});

describe('rows', () => {
  it('keeps the W3C content and adds the row fields under `mmu`', () => {
    const anno = toTableAnnotation(
      row({ status: 'draft', origin: 'ai', model: 'claude-opus-5-5' }),
      'Project 7',
    );
    expect(anno).toMatchObject({
      id: 'https://example.org/anno/1',
      projectId: 7,
      projectName: 'Project 7',
      creator: 'alice',
      mmu: { status: 'draft', origin: 'ai', model: 'claude-opus-5-5' },
    });
    expect(toContent(anno)).toEqual({
      id: 'https://example.org/anno/1',
      type: 'Annotation',
      motivation: 'commenting',
      creator: 'alice',
      body: [{ type: 'TextualBody', value: '<p>A red boat</p>' }],
      target: 'https://example.org/canvas/1#xywh=0,0,10,10',
    });
  });

  it('marks drafts, assistant annotations and uncertainty', () => {
    const draft = toTableAnnotation(
      row({
        status: 'draft',
        origin: 'ai',
        model: 'claude-opus-5-5',
        content: {
          ...row().content,
          body: [
            { type: 'TextualBody', value: 'x' },
            { purpose: 'assessing', value: 'Uncertain: date' },
          ],
        },
      }),
    );
    const { unmount } = renderWithProviders(
      <AnnotationOriginCell anno={draft} />,
    );
    expect(screen.getByTestId('origin-chip').textContent).toBe('Draft');
    expect(screen.getByTestId('uncertain-icon')).toBeTruthy();
    unmount();

    renderWithProviders(
      <AnnotationOriginCell
        anno={toTableAnnotation(row({ origin: 'ai', editedByHuman: true }))}
      />,
    );
    expect(screen.getByTestId('origin-chip').textContent).toBe(
      'Assistant, edited',
    );

    const human = renderWithProviders(
      <AnnotationOriginCell anno={toTableAnnotation(row())} />,
    );
    expect(human.container.querySelector('[data-testid]')).toBeNull();
  });
});

describe('dense rows', () => {
  it('shows the day only, and keeps long names on one line', async () => {
    const anno = toTableAnnotation(
      row({
        content: {
          ...row().content,
          creator: 'a.very.long.creator.name@example.org',
          creationDate: '29/11/2026 14:03',
        },
      }),
      'A project with a rather long title',
    );
    renderWithProviders(
      <table>
        <tbody>
          <AnnotationTableRow
            anno={anno}
            id="1"
            canEdit={false}
            isSelected={false}
            searchQuery=""
            onToggleSelect={() => undefined}
            onProjectClick={() => undefined}
            onEdit={() => undefined}
          />
        </tbody>
      </table>,
    );
    const date = screen.getByTestId('date-cell');
    expect(date.textContent).toBe('29/11/2026');
    fireEvent.mouseOver(date);
    expect((await screen.findByRole('tooltip')).textContent).toBe(
      '29/11/2026 14:03',
    );
    const creator = screen.getByTestId('creator-cell');
    expect(creator.className).toContain('MuiTypography-noWrap');
    expect(creator.textContent).toBe('a.very.long.creator.name@example.org');
    // The project link keeps the full name as its accessible name.
    expect(
      screen.getByRole('button', {
        name: 'A project with a rather long title',
      }),
    ).toBeTruthy();
  });
});

describe('annotations page', () => {
  afterEach(() => vi.unstubAllGlobals());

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
              tags: [],
              canvases: [],
              models: ['claude-opus-5-5'],
              batches: [],
              drafts: 1,
              uncertainDrafts: 0,
            }
          : {
              items: [
                row(),
                row({
                  id: 'https://example.org/anno/2',
                  rowId: 2,
                  status: 'draft',
                  origin: 'ai',
                  model: 'claude-opus-5-5',
                  content: {
                    ...row().content,
                    id: 'https://example.org/anno/2',
                  },
                }),
              ],
              total: 120,
              page: 0,
              pageSize: 50,
            };
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    return calls;
  };

  it('loads one page from the server and asks again for the next one', async () => {
    const calls = stubFetch();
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

    await screen.findAllByTestId('origin-chip');
    expect(screen.getAllByText('Project 7')).toHaveLength(2);
    const searches = () =>
      calls.filter((c) => c.includes('/annotation/search?'));
    expect(searches()).toHaveLength(1);
    expect(searches()[0]).toContain('sort=date');
    expect(searches()[0]).toContain('page=0');
    expect(screen.getByText(/1–50 (of|sur) 120/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    await waitFor(() =>
      expect(searches().some((c) => c.includes('page=1'))).toBe(true),
    );
  });

  it('sends the status filter to the server', async () => {
    const calls = stubFetch();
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
    await screen.findAllByTestId('origin-chip');

    // The full filter panel is folded by default.
    fireEvent.click(screen.getByTestId('annotation-filters-toggle'));
    fireEvent.mouseDown(await screen.findByLabelText('Status'));
    const listbox = await screen.findByRole('listbox');
    fireEvent.click(within(listbox).getByText(/Draft/));

    await waitFor(() =>
      expect(calls.some((c) => c.includes('status=draft'))).toBe(true),
    );
  });
});
