import dayjs from 'dayjs';
import type { AnnotationSortKey } from '../mirador/api/annotationApi';
import type {
  AnnotationSearchFilters,
  AnnotationSort,
  ConfidenceChoice,
} from './hooks/useAnnotationSearch';

/**
 * The Annotations page's search, in its address
 * (`/app/annotations?tab=review&batch=12&q=boat`), so that back/forward,
 * a reload or a shared link shows the same list. Values left at their
 * default stay out of the address.
 */

/** The page's tabs: every annotation, the review queue, the AI runs. */
export type AnnotationsTab = 'all' | 'review' | 'runs';

export interface AnnotationPageState {
  tab: AnnotationsTab;
  filters: AnnotationSearchFilters;
  sort: AnnotationSort;
  /** From 0 (the address shows it from 1). */
  page: number;
  pageSize: number;
}

export const DEFAULT_PAGE_SIZE = 50;
export const PAGE_SIZES = [25, 50, 100, 200];

/** All annotations: newest first. */
export const DEFAULT_SORT: AnnotationSort = {
  column: 'date',
  direction: 'desc',
};
/**
 * The review queue: "Check carefully" first (low, medium, not rated, then
 * confident); within each level, in the order the assistant wrote them.
 */
export const REVIEW_SORT: AnnotationSort = {
  column: 'confidence',
  direction: 'asc',
};

const SORT_KEYS: AnnotationSortKey[] = [
  'date',
  'updated',
  'creator',
  'project',
  'status',
  'confidence',
];
const CONFIDENCE_CHOICES: ConfidenceChoice[] = [
  'check',
  'confident',
  'unrated',
];

/** The sort a tab opens with. */
export const defaultSortOf = (tab: AnnotationsTab): AnnotationSort =>
  tab === 'review' ? REVIEW_SORT : DEFAULT_SORT;

const DAY = 'YYYY-MM-DD';

const parseDay = (value: string | null) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  // Without an offset, dayjs reads it as a local day.
  const day = dayjs(value);
  return day.isValid() ? day : null;
};

const ids = (values: string[]) => values.filter((v) => /^[1-9]\d*$/.test(v));

/** The page's search as an address says it; anything unknown is ignored. */
export const parseAnnotationSearch = (
  params: URLSearchParams,
): AnnotationPageState => {
  const status = params.get('status');
  const tabParam = params.get('tab');
  // The review queue is the list of drafts: `status=draft` is the same tab.
  const tab: AnnotationsTab =
    tabParam === 'runs'
      ? 'runs'
      : tabParam === 'review' || status === 'draft'
        ? 'review'
        : 'all';
  const origin = params.get('origin');
  const confidence = params.get('confidence') as ConfidenceChoice | null;

  const defaultSort = defaultSortOf(tab);
  const sortParam = params.get('sort') as AnnotationSortKey | null;
  const column =
    sortParam && SORT_KEYS.includes(sortParam) ? sortParam : defaultSort.column;
  const orderParam = params.get('order');
  const direction =
    orderParam === 'asc' || orderParam === 'desc'
      ? orderParam
      : column === defaultSort.column
        ? defaultSort.direction
        : 'desc';

  const pageParam = Number(params.get('page'));
  const sizeParam = Number(params.get('size'));

  return {
    tab,
    filters: {
      q: params.get('q') ?? '',
      projectIds: ids(params.getAll('project')),
      creators: params.getAll('creator'),
      tags: params.getAll('tag'),
      canvases: params.getAll('canvas'),
      batchIds: ids(params.getAll('batch')),
      status:
        tab === 'review' ? 'draft' : status === 'published' ? 'published' : '',
      origin: origin === 'human' || origin === 'ai' ? origin : '',
      uncertain: params.get('uncertain') === '1',
      hasSources: params.get('sources') === '1',
      confidence:
        confidence && CONFIDENCE_CHOICES.includes(confidence) ? confidence : '',
      dateFrom: parseDay(params.get('from')),
      dateTo: parseDay(params.get('to')),
    },
    sort: { column, direction },
    page: Number.isInteger(pageParam) && pageParam > 1 ? pageParam - 1 : 0,
    pageSize: PAGE_SIZES.includes(sizeParam) ? sizeParam : DEFAULT_PAGE_SIZE,
  };
};

/** The address query of the page's search (without `?`). */
export const annotationSearchToParams = (
  state: AnnotationPageState,
): URLSearchParams => {
  const { tab, filters, sort, page, pageSize } = state;
  const params = new URLSearchParams();
  // The review tab is the drafts: `status=draft` is not repeated.
  const shownTab: AnnotationsTab =
    tab === 'all' && filters.status === 'draft' ? 'review' : tab;
  if (shownTab !== 'all') params.set('tab', shownTab);
  if (filters.q.trim()) params.set('q', filters.q);
  filters.projectIds.forEach((v) => params.append('project', v));
  filters.creators.forEach((v) => params.append('creator', v));
  filters.tags.forEach((v) => params.append('tag', v));
  filters.canvases.forEach((v) => params.append('canvas', v));
  filters.batchIds.forEach((v) => params.append('batch', v));
  if (filters.status === 'published' && shownTab !== 'review') {
    params.set('status', 'published');
  }
  if (filters.origin) params.set('origin', filters.origin);
  if (filters.uncertain) params.set('uncertain', '1');
  if (filters.hasSources) params.set('sources', '1');
  if (filters.confidence) params.set('confidence', filters.confidence);
  if (filters.dateFrom) params.set('from', filters.dateFrom.format(DAY));
  if (filters.dateTo) params.set('to', filters.dateTo.format(DAY));
  const defaultSort = defaultSortOf(shownTab);
  if (
    sort.column !== defaultSort.column ||
    sort.direction !== defaultSort.direction
  ) {
    params.set('sort', sort.column);
    params.set('order', sort.direction);
  }
  if (page > 0) params.set('page', String(page + 1));
  if (pageSize !== DEFAULT_PAGE_SIZE) params.set('size', String(pageSize));
  return params;
};

/** The Annotations page's address for this search. */
export const annotationsUrl = (state: Partial<AnnotationPageState> = {}) => {
  const tab = state.tab ?? 'all';
  const query = annotationSearchToParams({
    tab,
    filters: { ...EMPTY_URL_FILTERS, ...state.filters },
    sort: state.sort ?? defaultSortOf(tab),
    page: state.page ?? 0,
    pageSize: state.pageSize ?? DEFAULT_PAGE_SIZE,
  }).toString();
  return `/app/annotations${query ? `?${query}` : ''}`;
};

const EMPTY_URL_FILTERS: AnnotationSearchFilters = {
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
