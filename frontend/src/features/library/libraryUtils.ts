export type LibraryView = 'grid' | 'list';
export type LibrarySort = 'recent' | 'name';
export type LibraryTab = 'media' | 'manifests';

export interface LibraryPrefs {
  tab: LibraryTab;
  sort: LibrarySort;
  view: LibraryView;
}

const PREFS_KEY = 'mmu.library.prefs';
export const DEFAULT_PREFS: LibraryPrefs = {
  tab: 'media',
  sort: 'recent',
  view: 'grid',
};

/** The tab, sort and view the user last chose (same for both tabs). */
export function readLibraryPrefs(): LibraryPrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}');
    return {
      tab: raw?.tab === 'manifests' ? 'manifests' : 'media',
      sort: raw?.sort === 'name' ? 'name' : 'recent',
      view: raw?.view === 'list' ? 'list' : 'grid',
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function storeLibraryPrefs(prefs: LibraryPrefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Blocked storage: the choice is not remembered.
  }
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
