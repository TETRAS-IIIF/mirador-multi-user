import type { LibrarySort } from './LibraryParts.tsx';

export const formatLibraryDate = (value: unknown): string => {
  const date = new Date(String(value ?? ''));
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
};

export const sortLibraryItems = <T extends { title: string; updated_at?: unknown }>(
  items: T[],
  sort: LibrarySort,
): T[] =>
  [...items].sort((a, b) =>
    sort === 'name'
      ? a.title.localeCompare(b.title)
      : new Date(String(b.updated_at ?? 0)).getTime() -
        new Date(String(a.updated_at ?? 0)).getTime(),
  );
