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
import { hostnameOf, sources, webUrl } from '../sources';
import { withDescription } from '../descriptionEdit';
import { withEditedContent } from '../../assistant/draftEdit';
import { AnnotationDetailPanel } from '../components/AnnotationDetailPanel';
import { AnnotationOriginCell } from '../components/AnnotationOriginCell';
import { AnnotationBodyContent } from '../components/AnnotationBodyContent';
import { AnnotationsContent } from '../components/AnnotationsContent';
import {
  annotationSearchToParams,
  parseAnnotationSearch,
} from '../annotationSearchUrl';
import {
  EMPTY_FILTERS,
  countActiveFilters,
  toSearchParams,
} from '../hooks/useAnnotationSearch';
import { searchQueryString } from '../../mirador/api/annotationApi';
import { Annotation, AnnotationMeta } from '../types';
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

const link = (id: unknown, label?: string) => ({
  id,
  type: 'Text',
  format: 'text/html',
  purpose: 'linking',
  ...(label ? { label } : {}),
});

const describing = {
  type: 'TextualBody',
  purpose: 'describing',
  value: '<p>Paris</p>',
};

const bodies = [
  describing,
  { type: 'TextualBody', purpose: 'tagging', value: 'city' },
  { type: 'TextualBody', purpose: 'assessing', value: 'Uncertain: date' },
  link('https://www.wikidata.org/wiki/Q90', 'Paris - Wikidata'),
  link('https://www.example.org/notes'),
];

const meta: AnnotationMeta = {
  rowId: 1,
  annotationPageId: 'c1/annotationPage',
  status: 'draft',
  origin: 'ai',
  batchId: 1,
  model: 'claude-opus-5-5',
  editedByHuman: false,
  hasOriginal: false,
  uncertain: true,
  hasSources: true,
  createdById: 1,
  acceptedById: null,
};

const annoWith = (body: unknown[], m: AnnotationMeta | null = meta) =>
  ({
    id: 'a1',
    projectId: 7,
    body,
    ...(m ? { mmu: m } : {}),
  }) as unknown as Annotation;

describe('sources()', () => {
  it('reads linking bodies as {url, title}, in order, each once', () => {
    expect(
      sources({ body: [...bodies, link('https://www.example.org/notes')] }),
    ).toEqual([
      { url: 'https://www.wikidata.org/wiki/Q90', title: 'Paris - Wikidata' },
      { url: 'https://www.example.org/notes', title: null },
    ]);
    expect(sources({ body: link('http://a.org/x') })).toEqual([
      { url: 'http://a.org/x', title: null },
    ]);
  });

  it('keeps only http(s) URLs and linking bodies', () => {
    expect(
      sources({
        body: [
          link('javascript:alert(1)', 'bad'),
          link('data:text/html,<b>x</b>'),
          link('ftp://a.org/f'),
          link('https://'),
          link(42),
          { id: 'https://a.org', purpose: 'commenting' },
          describing,
        ],
      }),
    ).toEqual([]);
    expect(sources({})).toEqual([]);
    expect(webUrl(' https://a.org/p ')).toBe('https://a.org/p');
    expect(hostnameOf('https://www.wikidata.org/wiki/Q90')).toBe(
      'wikidata.org',
    );
  });
});

describe('sources on the annotations page', () => {
  const renderPanel = (anno: Annotation) =>
    renderWithProviders(
      <AnnotationDetailPanel
        anno={anno}
        canEdit={false}
        position={{ index: 0, total: 1 }}
        searchQuery=""
        onClose={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onAccept={vi.fn()}
        onReject={vi.fn()}
        onEdit={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

  it('lists them in the detail panel, title else hostname, in a new tab', () => {
    renderPanel(annoWith([...bodies, link('javascript:alert(1)', 'Evil')]));
    const section = screen.getByTestId('panel-sources');
    expect(within(section).getByText('Sources')).toBeTruthy();
    const links = within(section).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual([
      'Paris - Wikidata',
      'example.org',
    ]);
    expect(links[0].getAttribute('href')).toBe(
      'https://www.wikidata.org/wiki/Q90',
    );
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(screen.queryByText('Evil')).toBeNull();
    // The bodies are not shown as text ("linking") in the content.
    expect(screen.queryByText('linking')).toBeNull();
  });

  it('shows no section without sources', () => {
    renderPanel(annoWith([describing]));
    expect(screen.queryByTestId('panel-sources')).toBeNull();
  });

  it('shows a link icon in the origin cell, with the sources in its tooltip', async () => {
    const { unmount } = renderWithProviders(
      <AnnotationOriginCell anno={annoWith(bodies)} />,
    );
    const icon = screen.getByTestId('sources-icon');
    expect(icon.getAttribute('aria-label')).toBe('Cites web sources');
    fireEvent.mouseOver(icon);
    expect(await screen.findByText('Paris - Wikidata')).toBeTruthy();
    expect(screen.getByText('example.org')).toBeTruthy();
    unmount();

    renderWithProviders(<AnnotationOriginCell anno={annoWith([describing])} />);
    expect(screen.queryByTestId('sources-icon')).toBeNull();
  });

  it("shows the icon on a person's annotation that cites sources too", () => {
    renderWithProviders(<AnnotationOriginCell anno={annoWith(bodies, null)} />);
    expect(screen.getByTestId('sources-icon')).toBeTruthy();
    expect(screen.queryByTestId('origin-chip')).toBeNull();
  });

  it('leaves source bodies out of the content cell', () => {
    renderWithProviders(
      <AnnotationBodyContent
        body={[describing, link('https://a.org')]}
        searchQuery=""
      />,
    );
    expect(screen.getByText('Paris')).toBeTruthy();
    expect(screen.queryByText('linking')).toBeNull();
  });
});

describe('edits keep the sources', () => {
  const linking = (content: Record<string, unknown>) =>
    (content.body as { purpose?: string }[]).filter(
      (b) => b.purpose === 'linking',
    );

  it('in the draft editor and the review edits', () => {
    const edited = withEditedContent({ body: bodies }, 'Lutetia', ['town']);
    expect(linking(edited)).toEqual(bodies.slice(3));
  });

  it('when the description is edited in place', () => {
    const edited = withDescription({ body: bodies }, 'Lutetia');
    expect(edited).not.toBeNull();
    expect(linking(edited!)).toEqual(bodies.slice(3));
    expect(JSON.stringify(edited)).toContain('Lutetia');
  });
});

describe('"With web sources" filter', () => {
  it('is in the address, the count and the search query', () => {
    const filters = { ...EMPTY_FILTERS, hasSources: true };
    const params = annotationSearchToParams({
      tab: 'all',
      filters,
      sort: { column: 'date', direction: 'desc' },
      page: 0,
      pageSize: 50,
    });
    expect(params.get('sources')).toBe('1');
    expect(parseAnnotationSearch(params).filters.hasSources).toBe(true);
    expect(
      parseAnnotationSearch(new URLSearchParams()).filters.hasSources,
    ).toBe(false);
    expect(countActiveFilters(filters)).toBe(1);
    const query = searchQueryString(
      toSearchParams(filters, { column: 'date', direction: 'desc' }, 0, 50),
    );
    expect(query).toContain('hasSources=true');
    expect(
      searchQueryString(
        toSearchParams(
          EMPTY_FILTERS,
          { column: 'date', direction: 'desc' },
          0,
          50,
        ),
      ),
    ).not.toContain('hasSources');
  });

  describe('on the page', () => {
    let calls: string[] = [];
    beforeEach(() => {
      calls = [];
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
            : { items: [], total: 0, page: 0, pageSize: 50 };
          return new Response(JSON.stringify(body), { status: 200 });
        }),
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('filters the search and shows a chip', async () => {
      renderWithProviders(
        <MemoryRouter>
          <AnnotationsContent
            userProjects={
              [{ id: 7, title: 'P', rights: 'editor' }] as unknown as Project[]
            }
            setSelectedProjectId={() => undefined}
            handleSetMiradorState={() => undefined}
            showProjects={() => undefined}
          />
        </MemoryRouter>,
      );
      await screen.findByTestId('empty-state');
      const toggle = screen.getByTestId('annotation-filters-toggle');
      if (toggle.getAttribute('aria-expanded') !== 'true') {
        fireEvent.click(toggle);
      }
      fireEvent.click(await screen.findByLabelText('With web sources'));
      await waitFor(() =>
        expect(
          calls.some(
            (c) =>
              c.includes('/annotation/search?') &&
              c.includes('hasSources=true'),
          ),
        ).toBe(true),
      );
      // Folded, the filter shows as a chip.
      fireEvent.click(toggle);
      expect(
        (await screen.findAllByTestId('annotation-filter-chip')).map(
          (c) => c.textContent,
        ),
      ).toContain('With web sources');
    });
  });
});
