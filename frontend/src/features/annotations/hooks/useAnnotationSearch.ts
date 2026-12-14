import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Dayjs } from 'dayjs';
import {
  AnnotationSearchParams,
  AnnotationSearchRow,
  AnnotationSortKey,
  ConfidenceFilter,
  getAnnotationFacets,
  searchAnnotations,
} from '../../mirador/api/annotationApi';
import { Project } from '../../projects/types/types';
import { Annotation, AnnotationOrigin, AnnotationStatus } from '../types';
import {
  AnnotationPageState,
  AnnotationsTab,
  annotationSearchToParams,
  defaultSortOf,
  parseAnnotationSearch,
} from '../annotationSearchUrl';

/**
 * The AI confidence filter, in plain words: "Check carefully" (low or
 * medium), "Looks confident" (high), or not rated.
 */
export type ConfidenceChoice = '' | 'check' | 'confident' | 'unrated';

const CONFIDENCE_LEVELS: Record<ConfidenceChoice, ConfidenceFilter[]> = {
  '': [],
  check: ['low', 'medium'],
  confident: ['high'],
  unrated: ['unknown'],
};

export interface AnnotationSearchFilters {
  q: string;
  projectIds: string[];
  creators: string[];
  tags: string[];
  canvases: string[];
  batchIds: string[];
  status: AnnotationStatus | '';
  origin: AnnotationOrigin | '';
  uncertain: boolean;
  hasSources: boolean;
  confidence: ConfidenceChoice;
  dateFrom: Dayjs | null;
  dateTo: Dayjs | null;
}

export const EMPTY_FILTERS: AnnotationSearchFilters = {
  q: '',
  projectIds: [],
  creators: [],
  tags: [],
  canvases: [],
  batchIds: [],
  status: '',
  origin: '',
  uncertain: false,
  hasSources: false,
  confidence: '',
  dateFrom: null,
  dateTo: null,
};

export interface AnnotationSort {
  column: AnnotationSortKey;
  direction: 'asc' | 'desc';
}

export const ANNOTATIONS_QUERY_KEY = ['annotations-page'];

const SEARCH_DELAY_MS = 300;

/** A search row as the table shows it: the W3C content plus row fields. */
export const toTableAnnotation = (
  row: AnnotationSearchRow,
  projectName?: string,
): Annotation => ({
  ...(row.content as Partial<Annotation>),
  id: row.id,
  projectId: row.projectId,
  projectName,
  mmu: {
    rowId: row.rowId,
    annotationPageId: row.annotationPageId,
    status: row.status,
    origin: row.origin,
    batchId: row.batchId,
    model: row.model,
    editedByHuman: row.editedByHuman,
    hasOriginal: Boolean(row.hasOriginal),
    uncertain: row.uncertain,
    hasSources: row.hasSources ?? false,
    confidence: row.confidence ?? null,
    createdById: row.createdById,
    acceptedById: row.acceptedById,
    acceptedBy: row.acceptedBy ?? null,
    acceptedAt: row.acceptedAt ?? null,
  },
});

/** Search parameters sent for the filters, sort and page. */
export const toSearchParams = (
  filters: AnnotationSearchFilters,
  sort: AnnotationSort,
  page: number,
  pageSize: number,
): AnnotationSearchParams => ({
  q: filters.q.trim() || undefined,
  projectIds: filters.projectIds.map(Number),
  creators: filters.creators,
  tags: filters.tags,
  canvases: filters.canvases,
  batchIds: filters.batchIds.map(Number),
  status: filters.status || undefined,
  origin: filters.origin || undefined,
  uncertain: filters.uncertain || undefined,
  hasSources: filters.hasSources || undefined,
  confidence: CONFIDENCE_LEVELS[filters.confidence],
  // Whole local days.
  dateFrom: filters.dateFrom?.startOf('day').toISOString(),
  dateTo: filters.dateTo?.endOf('day').toISOString(),
  sort: sort.column,
  order: sort.direction,
  page,
  pageSize,
});

/** Number of filters set, the search text apart. */
export const countActiveFilters = (filters: AnnotationSearchFilters) =>
  [
    filters.projectIds.length > 0,
    filters.creators.length > 0,
    filters.tags.length > 0,
    filters.canvases.length > 0,
    filters.batchIds.length > 0,
    filters.status !== '',
    filters.origin !== '',
    filters.uncertain,
    filters.hasSources,
    filters.confidence !== '',
    filters.dateFrom !== null,
    filters.dateTo !== null,
  ].filter(Boolean).length;

/** How a change is written to the address. */
interface UpdateOptions {
  /** Replace the history entry instead of adding one (typing). */
  replace?: boolean;
}

/**
 * The Annotations page's search. The address is the source of truth
 * (`annotationSearchUrl.ts`): a discrete change (a filter, the sort, a page,
 * a tab) adds a history entry, so back/forward restores it; the search text
 * is written once typing pauses, replacing the entry.
 */
export const useAnnotationSearch = (userProjects: Project[]) => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(
    () => parseAnnotationSearch(searchParams),
    [searchParams],
  );
  // Several changes in one event (filters, then sort) build on each other,
  // not on the address of the last render.
  const latest = useRef(searchParams);
  latest.current = searchParams;

  const update = useCallback(
    (
      change: (prev: AnnotationPageState) => AnnotationPageState,
      { replace = false }: UpdateOptions = {},
    ) => {
      const next = annotationSearchToParams(
        change(parseAnnotationSearch(latest.current)),
      );
      if (next.toString() === latest.current.toString()) return;
      latest.current = next;
      setSearchParams(next, { replace });
    },
    [setSearchParams],
  );

  // The text box answers at once; the address follows when typing pauses.
  const [qInput, setQInput] = useState(state.filters.q);
  /** The text this page last wrote to the address. */
  const writtenQ = useRef(state.filters.q);
  useEffect(() => {
    // Back/forward or a link changed it: the box shows it.
    if (state.filters.q !== writtenQ.current) {
      writtenQ.current = state.filters.q;
      setQInput(state.filters.q);
    }
  }, [state.filters.q]);
  useEffect(() => {
    if (qInput === writtenQ.current) return undefined;
    const timer = setTimeout(() => {
      writtenQ.current = qInput;
      update(
        (prev) => ({
          ...prev,
          filters: { ...prev.filters, q: qInput },
          page: 0,
        }),
        { replace: true },
      );
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [qInput, update]);

  const { filters: urlFilters, sort, page, pageSize, tab } = state;
  const filters = useMemo(
    () => ({ ...urlFilters, q: qInput }),
    [urlFilters, qInput],
  );

  /** Changing a filter goes back to the first page. */
  const setFilters = useCallback(
    (patch: Partial<AnnotationSearchFilters>) => {
      const { q, ...others } = patch;
      if (q !== undefined) setQInput(q);
      if (Object.keys(others).length === 0) return;
      update((prev) => ({
        ...prev,
        // The drafts are the review tab; leaving them leaves it.
        tab:
          others.status === undefined
            ? prev.tab
            : others.status === 'draft'
              ? 'review'
              : prev.tab === 'review'
                ? 'all'
                : prev.tab,
        filters: { ...prev.filters, ...others },
        page: 0,
      }));
    },
    [update],
  );

  const resetFilters = useCallback(() => {
    update((prev) => ({
      ...prev,
      filters: {
        ...EMPTY_FILTERS,
        q: prev.filters.q,
        // The tab stays: the review queue keeps to drafts.
        status: prev.tab === 'review' ? 'draft' : '',
      },
      page: 0,
    }));
  }, [update]);

  /** Sorts by a column; same column again flips the direction. */
  const setSort = useCallback(
    (column: AnnotationSortKey, direction?: 'asc' | 'desc') => {
      update((prev) => ({
        ...prev,
        sort: {
          column,
          direction:
            direction ??
            (prev.sort.column === column && prev.sort.direction === 'desc'
              ? 'asc'
              : 'desc'),
        },
        page: 0,
      }));
    },
    [update],
  );

  const setPage = useCallback(
    (next: number) => update((prev) => ({ ...prev, page: next })),
    [update],
  );

  const setPageSize = useCallback(
    (size: number) => update((prev) => ({ ...prev, pageSize: size, page: 0 })),
    [update],
  );

  /**
   * Shows a tab. `filters` replace the current ones when given (the
   * assistant, a run's "Review"); the sort is the tab's own unless given.
   */
  const showTab = useCallback(
    (
      next: AnnotationsTab,
      {
        filters: replaced,
        sort: nextSort,
      }: {
        filters?: Partial<AnnotationSearchFilters>;
        sort?: AnnotationSort;
      } = {},
    ) => {
      if (replaced?.q !== undefined) setQInput(replaced.q);
      update((prev) => {
        const base = replaced
          ? { ...EMPTY_FILTERS, ...replaced, q: replaced.q ?? prev.filters.q }
          : prev.filters;
        if (replaced?.q !== undefined) writtenQ.current = replaced.q;
        return {
          ...prev,
          tab: next,
          filters: {
            ...base,
            status:
              next === 'review'
                ? 'draft'
                : base.status === 'draft'
                  ? ''
                  : base.status,
          },
          sort: nextSort ?? (next === 'runs' ? prev.sort : defaultSortOf(next)),
          page: 0,
        };
      });
    },
    [update],
  );

  const params = useMemo(
    // The text as in the address: once typing pauses.
    () => toSearchParams(urlFilters, sort, page, pageSize),
    [urlFilters, sort, page, pageSize],
  );

  const projectNames = useMemo(
    () => new Map(userProjects.map((p) => [String(p.id), p.title])),
    [userProjects],
  );

  const result = useQuery({
    queryKey: [...ANNOTATIONS_QUERY_KEY, 'search', params],
    queryFn: () => searchAnnotations(params),
    placeholderData: keepPreviousData,
  });

  const facets = useQuery({
    queryKey: [...ANNOTATIONS_QUERY_KEY, 'facets'],
    queryFn: getAnnotationFacets,
  });

  const annotations = useMemo(
    () =>
      (result.data?.items ?? []).map((row) =>
        toTableAnnotation(row, projectNames.get(String(row.projectId))),
      ),
    [result.data, projectNames],
  );

  /** Reload after a change (accept, delete, edit). */
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ANNOTATIONS_QUERY_KEY }),
    [queryClient],
  );

  return {
    tab,
    showTab,
    filters,
    setFilters,
    resetFilters,
    activeFilterCount: countActiveFilters(filters),
    sort,
    setSort,
    page,
    setPage,
    pageSize,
    setPageSize,
    annotations,
    total: result.data?.total ?? 0,
    loading: result.isPending,
    fetching: result.isFetching,
    error: result.error,
    facets: facets.data,
    refresh,
  };
};
