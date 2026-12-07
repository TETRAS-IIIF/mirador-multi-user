import { useCallback, useState } from 'react';

export type LibraryView = 'grid' | 'list';
export type LibrarySort = 'recent' | 'name';
/** The two library panels of the side bar; also their panel ids. */
export type LibraryKind = 'media' | 'manifests';

export const MEDIA_PANEL: LibraryKind = 'media';
export const MANIFESTS_PANEL: LibraryKind = 'manifests';

export interface LibraryPrefs {
  sort: LibrarySort;
  view: LibraryView;
}

const prefsKey = (kind: LibraryKind) => `mmu.library.prefs.${kind}`;
/** Before the split: one record for the Library's two tabs. */
const OLD_PREFS_KEY = 'mmu.library.prefs';
export const DEFAULT_PREFS: LibraryPrefs = { sort: 'recent', view: 'grid' };

const parsePrefs = (raw: unknown): LibraryPrefs => {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  return {
    sort: value.sort === 'name' ? 'name' : 'recent',
    view: value.view === 'list' ? 'list' : 'grid',
  };
};

/**
 * The sort and view the user last chose in this panel; the first time,
 * the ones chosen in the former single Library.
 */
export function readLibraryPrefs(kind: LibraryKind): LibraryPrefs {
  try {
    const stored =
      window.localStorage.getItem(prefsKey(kind)) ??
      window.localStorage.getItem(OLD_PREFS_KEY);
    return parsePrefs(JSON.parse(stored ?? '{}'));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function storeLibraryPrefs(kind: LibraryKind, prefs: LibraryPrefs) {
  try {
    window.localStorage.setItem(prefsKey(kind), JSON.stringify(prefs));
  } catch {
    // Blocked storage: the choice is not remembered.
  }
}

/** A panel's sort and view, remembered in the browser. */
export function useLibraryPrefs(kind: LibraryKind) {
  const [prefs, setPrefs] = useState<LibraryPrefs>(() =>
    readLibraryPrefs(kind),
  );
  const update = useCallback(
    (change: Partial<LibraryPrefs>) =>
      setPrefs((prev) => {
        const next = { ...prev, ...change };
        storeLibraryPrefs(kind, next);
        return next;
      }),
    [kind],
  );
  return [prefs, update] as const;
}

const timeOf = (value: unknown): number => {
  const time = new Date(String(value ?? '')).getTime();
  return Number.isNaN(time) ? 0 : time;
};

export const formatLibraryDate = (value: unknown): string => {
  const time = timeOf(value);
  return time ? new Date(time).toLocaleDateString() : '';
};

/** Recent first (last update), or by name; the same for media and manifests. */
export const sortLibraryItems = <
  T extends { title: string; updated_at?: unknown },
>(
  items: T[],
  sort: LibrarySort,
): T[] =>
  [...items].sort((a, b) =>
    sort === 'name'
      ? (a.title ?? '').localeCompare(b.title ?? '', undefined, {
          sensitivity: 'base',
          numeric: true,
        })
      : timeOf(b.updated_at) - timeOf(a.updated_at),
  );

/** Title search: every word, case and accents ignored. */
export function matchesSearch(title: string, search: string): boolean {
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  const haystack = normalize(title ?? '');
  return normalize(search)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
