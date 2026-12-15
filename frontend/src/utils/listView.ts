import dayjs from 'dayjs';

/**
 * Search, filters, sort and paging of the project, manifest and media lists.
 *
 * The same rules as the backend's `utils/paged-list` (GET …?page=&q=…), so a
 * list can move to server paging without changing what users see.
 */

export const LIST_SORT_FIELDS = ['updated_at', 'created_at', 'title'] as const;
export type ListSortField = (typeof LIST_SORT_FIELDS)[number];
export type ListSortDir = 'asc' | 'desc';
export const LIST_OWNER_FILTERS = ['all', 'mine', 'shared'] as const;
export type ListOwnerFilter = (typeof LIST_OWNER_FILTERS)[number];
/** "Updated" filter: any time, or within the last N days. */
export const LIST_UPDATED_FILTERS = ['any', '7d', '30d', '365d'] as const;
export type ListUpdatedFilter = (typeof LIST_UPDATED_FILTERS)[number];
export const LIST_PAGE_SIZES = [10, 20, 50, 100] as const;
export const DEFAULT_LIST_PAGE_SIZE = 20;

export interface ListState {
  q: string;
  owner: ListOwnerFilter;
  tags: string[];
  /** Media types (medias only). */
  types: string[];
  updated: ListUpdatedFilter;
  sort: ListSortField;
  dir: ListSortDir;
  page: number;
  size: number;
}

export const DEFAULT_LIST_STATE: ListState = {
  q: '',
  owner: 'all',
  tags: [],
  types: [],
  updated: 'any',
  sort: 'updated_at',
  dir: 'desc',
  page: 1,
  size: DEFAULT_LIST_PAGE_SIZE,
};

/** What the list reads on an item. */
export interface ListViewItem {
  id: number;
  title?: string | null;
  description?: string | null;
  tags?: string[] | null;
  shared?: boolean;
  mediaTypes?: string | null;
  created_at?: unknown;
  updated_at?: unknown;
}

export interface ListViewResult<T> {
  /** Items of the page shown. */
  pageItems: T[];
  /** Every item that matches, sorted (metadata table, bulk selection). */
  allItems: T[];
  total: number;
  /** Page shown: the requested one, or the last one after a delete. */
  page: number;
  totalPages: number;
  /** Every tag of the list, before filtering. */
  availableTags: string[];
}

/** Lower case, accents removed: "Códice" matches "codice". */
export const normalizeText = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const toTime = (value: unknown) => {
  if (value === null || value === undefined || value === '') return NaN;
  const time = dayjs(value as string).valueOf();
  return Number.isFinite(time) ? time : NaN;
};

const DAY = 86_400_000;
const UPDATED_DAYS: Record<ListUpdatedFilter, number | null> = {
  any: null,
  '7d': 7,
  '30d': 30,
  '365d': 365,
};

const collator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
});

export const hasActiveFilters = (state: ListState) =>
  state.q.trim() !== '' ||
  state.owner !== 'all' ||
  state.tags.length > 0 ||
  state.types.length > 0 ||
  state.updated !== 'any';

export function matchesListState(
  item: ListViewItem,
  state: ListState,
  now = Date.now(),
) {
  if (state.owner === 'mine' && item.shared) return false;
  if (state.owner === 'shared' && !item.shared) return false;
  if (state.types.length && !state.types.includes(item.mediaTypes ?? '')) {
    return false;
  }
  const itemTags = (item.tags ?? []).map(normalizeText);
  if (state.tags.some((tag) => !itemTags.includes(normalizeText(tag)))) {
    return false;
  }
  const days = UPDATED_DAYS[state.updated];
  if (days !== null) {
    const updated = toTime(item.updated_at);
    if (Number.isNaN(updated) || updated < now - days * DAY) return false;
  }
  const query = normalizeText(state.q).trim();
  if (query) {
    const haystack = normalizeText(
      [item.title, item.description, ...(item.tags ?? [])].join(' '),
    );
    if (!query.split(/\s+/).every((word) => haystack.includes(word))) {
      return false;
    }
  }
  return true;
}

export function compareListItems(
  a: ListViewItem,
  b: ListViewItem,
  sort: ListSortField,
  dir: ListSortDir,
) {
  let result: number;
  if (sort === 'title') {
    result = collator.compare(a.title ?? '', b.title ?? '');
  } else {
    const ta = toTime(a[sort]);
    const tb = toTime(b[sort]);
    result = (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
  }
  if (result === 0) result = a.id - b.id; // same order on every page
  return dir === 'asc' ? result : -result;
}

/** Distinct tags; spellings that differ only by case or accent count once. */
export function collectTags(items: ListViewItem[]) {
  const tags = new Map<string, string>();
  for (const item of items) {
    for (const tag of item.tags ?? []) {
      const key = normalizeText(tag);
      if (key && !tags.has(key)) tags.set(key, tag);
    }
  }
  return [...tags.values()].sort(collator.compare);
}

export function applyListState<T extends ListViewItem>(
  items: T[],
  state: ListState,
  now = Date.now(),
): ListViewResult<T> {
  const allItems = items
    .filter((item) => matchesListState(item, state, now))
    .sort((a, b) => compareListItems(a, b, state.sort, state.dir));
  const totalPages = Math.max(Math.ceil(allItems.length / state.size), 1);
  const page = Math.min(Math.max(state.page, 1), totalPages);
  const start = (page - 1) * state.size;
  return {
    pageItems: allItems.slice(start, start + state.size),
    allItems,
    total: allItems.length,
    page,
    totalPages,
    availableTags: collectTags(items),
  };
}

/** Default direction of a sort field: A→Z for titles, newest first for dates. */
export const defaultDirFor = (sort: ListSortField): ListSortDir =>
  sort === 'title' ? 'asc' : 'desc';
