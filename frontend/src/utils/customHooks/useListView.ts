import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  applyListState,
  DEFAULT_LIST_STATE,
  defaultDirFor,
  hasActiveFilters,
  LIST_OWNER_FILTERS,
  LIST_PAGE_SIZES,
  LIST_SORT_FIELDS,
  LIST_UPDATED_FILTERS,
  ListOwnerFilter,
  ListSortDir,
  ListSortField,
  ListState,
  ListUpdatedFilter,
  ListViewItem,
  ListViewResult,
} from '../listView.ts';

/** The list settings, as kept in the URL: `?q=&owner=&tags=&sort=&dir=&page=`. */
const PARAM = {
  q: 'q',
  owner: 'owner',
  tags: 'tags',
  types: 'type',
  updated: 'updated',
  sort: 'sort',
  dir: 'dir',
  page: 'page',
} as const;

const pageSizeKey = (listKey: string) => `mmu.list.${listKey}.pageSize`;

const readPageSize = (listKey: string) => {
  try {
    const stored = Number(localStorage.getItem(pageSizeKey(listKey)));
    return (LIST_PAGE_SIZES as readonly number[]).includes(stored)
      ? stored
      : DEFAULT_LIST_STATE.size;
  } catch {
    return DEFAULT_LIST_STATE.size;
  }
};

const oneOf = <T extends string>(
  values: readonly T[],
  value: string | null,
  fallback: T,
): T =>
  value && (values as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

const splitList = (value: string | null) =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

export function readListState(
  params: URLSearchParams,
  size: number,
): ListState {
  const sort = oneOf<ListSortField>(
    LIST_SORT_FIELDS,
    params.get(PARAM.sort),
    DEFAULT_LIST_STATE.sort,
  );
  return {
    q: params.get(PARAM.q) ?? '',
    owner: oneOf<ListOwnerFilter>(
      LIST_OWNER_FILTERS,
      params.get(PARAM.owner),
      'all',
    ),
    tags: splitList(params.get(PARAM.tags)),
    types: splitList(params.get(PARAM.types)),
    updated: oneOf<ListUpdatedFilter>(
      LIST_UPDATED_FILTERS,
      params.get(PARAM.updated),
      'any',
    ),
    sort,
    dir: oneOf<ListSortDir>(
      ['asc', 'desc'],
      params.get(PARAM.dir),
      defaultDirFor(sort),
    ),
    page: Math.max(Number.parseInt(params.get(PARAM.page) ?? '', 10) || 1, 1),
    size,
  };
}

/** Writes the state into the params, leaving out the default values. */
export function writeListState(params: URLSearchParams, state: ListState) {
  const next = new URLSearchParams(params);
  const set = (key: string, value: string, fallback: string) => {
    if (value && value !== fallback) next.set(key, value);
    else next.delete(key);
  };
  set(PARAM.q, state.q, '');
  set(PARAM.owner, state.owner, 'all');
  set(PARAM.tags, state.tags.join(','), '');
  set(PARAM.types, state.types.join(','), '');
  set(PARAM.updated, state.updated, 'any');
  set(PARAM.sort, state.sort, DEFAULT_LIST_STATE.sort);
  set(PARAM.dir, state.dir, defaultDirFor(state.sort));
  set(PARAM.page, String(state.page), '1');
  return next;
}

export interface ListView<T> extends ListViewResult<T> {
  state: ListState;
  filtered: boolean;
  setQuery: (q: string) => void;
  setOwner: (owner: ListOwnerFilter) => void;
  setTags: (tags: string[]) => void;
  setTypes: (types: string[]) => void;
  setUpdated: (updated: ListUpdatedFilter) => void;
  setSort: (sort: ListSortField) => void;
  toggleDir: () => void;
  setPage: (page: number, options?: { replace?: boolean }) => void;
  setPageSize: (size: number) => void;
  clearFilters: () => void;
}

/**
 * State of one list (projects, manifests, medias) and the page to show.
 *
 * Search, filters, sort and page live in the URL, so the back button, a reload
 * or a shared link keep the view; the page size is remembered per list. Any
 * change other than the page goes back to page 1.
 */
export function useListView<T extends ListViewItem>(
  listKey: string,
  items: T[],
): ListView<T> {
  const [params, setParams] = useSearchParams();
  const [size, setSize] = useState(() => readPageSize(listKey));
  const state = useMemo(() => readListState(params, size), [params, size]);
  const result = useMemo(() => applyListState(items, state), [items, state]);

  // The query string as last written. The router applies a navigation in a
  // transition: a click right after a change would otherwise start from the
  // old URL and undo it. Synced from the router when it shows a new location.
  const latest = useRef(params);
  useEffect(() => {
    latest.current = params;
  }, [params]);
  const write = useCallback(
    (next: URLSearchParams, options?: { replace?: boolean }) => {
      latest.current = next;
      setParams(next, options);
    },
    [setParams],
  );

  const update = useCallback(
    (
      change: Partial<ListState> | ((state: ListState) => Partial<ListState>),
    ) => {
      const current = latest.current;
      const previous = readListState(current, DEFAULT_LIST_STATE.size);
      const changed = typeof change === 'function' ? change(previous) : change;
      write(writeListState(current, { ...previous, page: 1, ...changed }), {
        replace: true,
      });
    },
    [write],
  );

  return {
    ...result,
    state,
    filtered: hasActiveFilters(state),
    setQuery: useCallback((q: string) => update({ q }), [update]),
    setOwner: useCallback((owner) => update({ owner }), [update]),
    setTags: useCallback((tags) => update({ tags }), [update]),
    setTypes: useCallback((types) => update({ types }), [update]),
    setUpdated: useCallback((updated) => update({ updated }), [update]),
    setSort: useCallback(
      (sort: ListSortField) => update({ sort, dir: defaultDirFor(sort) }),
      [update],
    ),
    toggleDir: useCallback(
      () =>
        update((previous) => ({
          dir: previous.dir === 'asc' ? 'desc' : 'asc',
        })),
      [update],
    ),
    // A page change is a step the back button can undo.
    setPage: useCallback(
      (page: number, options?: { replace?: boolean }) => {
        const next = new URLSearchParams(latest.current);
        if (page > 1) next.set(PARAM.page, String(page));
        else next.delete(PARAM.page);
        write(next, options);
      },
      [write],
    ),
    setPageSize: useCallback(
      (pageSize: number) => {
        try {
          localStorage.setItem(pageSizeKey(listKey), String(pageSize));
        } catch {
          // Private mode: the size holds until the next reload.
        }
        setSize(pageSize);
        update({});
      },
      [listKey, update],
    ),
    clearFilters: useCallback(
      () =>
        update({ q: '', owner: 'all', tags: [], types: [], updated: 'any' }),
      [update],
    ),
  };
}
