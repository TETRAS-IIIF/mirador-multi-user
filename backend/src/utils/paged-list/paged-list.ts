import {
  LIST_MAX_PAGE_SIZE,
  ListOwnerFilter,
  ListQueryDto,
  ListSortField,
} from './list-query.dto';

/** What the list helpers read on an item. */
export interface ListableItem {
  id: number;
  title?: string | null;
  description?: string | null;
  tags?: string[] | null;
  shared?: boolean;
  created_at?: Date | string | null;
  updated_at?: Date | string | null;
  mediaTypes?: string | null;
  origin?: string | null;
}

export interface ParsedListQuery {
  paged: boolean;
  page: number;
  size: number;
  q: string;
  sort: ListSortField;
  dir: 'asc' | 'desc';
  owner: ListOwnerFilter;
  tags: string[];
  types: string[];
  origins: string[];
  updatedFrom?: number;
  updatedTo?: number;
}

export interface PagedList<T> {
  items: T[];
  /** Items that match the filters, all pages together. */
  total: number;
  /** Page served: the requested one, or the last one if it was past the end. */
  page: number;
  size: number;
  /** Every tag of the user's items, before filtering, for the tag filter. */
  tags: string[];
}

export const DEFAULT_PAGE_SIZE = 20;

const splitList = (value?: string) =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

/** Lower case, accents removed: "Códice" matches "codice". */
export const normalizeText = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const toTime = (value: unknown) => {
  if (value === null || value === undefined || value === '') return NaN;
  return new Date(value as string).getTime();
};

export function parseListQuery(query: ListQueryDto = {}): ParsedListQuery {
  const paged = query.page !== undefined || query.size !== undefined;
  const size = Math.min(
    Math.max(Number(query.size) || DEFAULT_PAGE_SIZE, 1),
    LIST_MAX_PAGE_SIZE,
  );
  const sort = query.sort ?? 'updated_at';
  // An end date without a time means "the whole day".
  const updatedTo = query.updatedTo
    ? toTime(query.updatedTo) +
      (/^\d{4}-\d{2}-\d{2}$/.test(query.updatedTo) ? 86_400_000 - 1 : 0)
    : undefined;
  return {
    paged,
    page: Math.max(Number(query.page) || 1, 1),
    size,
    q: normalizeText(query.q ?? '').trim(),
    sort,
    dir: query.dir ?? (sort === 'title' ? 'asc' : 'desc'),
    owner: query.owner ?? 'all',
    tags: splitList(query.tags).map(normalizeText),
    types: splitList(query.type),
    origins: splitList(query.origin),
    updatedFrom: query.updatedFrom ? toTime(query.updatedFrom) : undefined,
    updatedTo,
  };
}

function matches(item: ListableItem, q: ParsedListQuery) {
  if (q.owner === 'mine' && item.shared) return false;
  if (q.owner === 'shared' && !item.shared) return false;
  if (q.types.length && !q.types.includes(item.mediaTypes ?? '')) return false;
  if (q.origins.length && !q.origins.includes(item.origin ?? '')) return false;

  const itemTags = (item.tags ?? []).map(normalizeText);
  if (q.tags.some((tag) => !itemTags.includes(tag))) return false;

  if (q.updatedFrom !== undefined || q.updatedTo !== undefined) {
    const updated = toTime(item.updated_at);
    if (Number.isNaN(updated)) return false;
    if (q.updatedFrom !== undefined && updated < q.updatedFrom) return false;
    if (q.updatedTo !== undefined && updated > q.updatedTo) return false;
  }

  if (q.q) {
    const words = q.q.split(/\s+/);
    const haystack = normalizeText(
      [item.title, item.description, ...(item.tags ?? [])].join(' '),
    );
    if (!words.every((word) => haystack.includes(word))) return false;
  }
  return true;
}

const collator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
});

function compare(a: ListableItem, b: ListableItem, q: ParsedListQuery) {
  let result: number;
  if (q.sort === 'title') {
    result = collator.compare(a.title ?? '', b.title ?? '');
  } else {
    const ta = toTime(a[q.sort]);
    const tb = toTime(b[q.sort]);
    result = (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
  }
  if (result === 0) result = a.id - b.id; // stable order across pages
  return q.dir === 'asc' ? result : -result;
}

/** Distinct tags; spellings that differ only by case or accent count once. */
export function collectTags(items: ListableItem[]) {
  const tags = new Map<string, string>();
  for (const item of items) {
    for (const tag of item.tags ?? []) {
      const key = normalizeText(tag);
      if (key && !tags.has(key)) tags.set(key, tag);
    }
  }
  return [...tags.values()].sort(collator.compare);
}

/**
 * Filters, sorts and pages a user's list. Without paging parameters it gives
 * back the array as the route always did (filtered and sorted only when asked).
 */
export function pageList<T extends ListableItem>(
  items: T[],
  query?: ListQueryDto,
): T[] | PagedList<T> {
  const asked = Object.values(query ?? {}).some((v) => v !== undefined);
  if (!asked) return items;
  const q = parseListQuery(query);
  const filtered = items.filter((item) => matches(item, q));
  if (!q.paged) {
    return query?.sort || query?.dir
      ? filtered.sort((a, b) => compare(a, b, q))
      : filtered;
  }
  filtered.sort((a, b) => compare(a, b, q));
  const lastPage = Math.max(Math.ceil(filtered.length / q.size), 1);
  const page = Math.min(q.page, lastPage);
  const start = (page - 1) * q.size;
  return {
    items: filtered.slice(start, start + q.size),
    total: filtered.length,
    page,
    size: q.size,
    tags: collectTags(items),
  };
}
