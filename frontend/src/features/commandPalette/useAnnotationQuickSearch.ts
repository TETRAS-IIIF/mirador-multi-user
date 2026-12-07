import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { searchAnnotations } from '../mirador/api/annotationApi.ts';

export const ANNOTATION_RESULTS = 5;
const SEARCH_DELAY_MS = 300;
const MIN_LENGTH = 2;

/**
 * The first annotations matching the search box's text, from the server's
 * annotation search (the Annotations page's), once the user stops typing.
 */
export const useAnnotationQuickSearch = (text: string) => {
  const [q, setQ] = useState(text.trim());
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const enabled = q.length >= MIN_LENGTH;
  const result = useQuery({
    queryKey: ['command-palette', 'annotations', q],
    queryFn: () =>
      searchAnnotations({
        q,
        sort: 'updated',
        order: 'desc',
        page: 0,
        pageSize: ANNOTATION_RESULTS,
      }),
    enabled,
    staleTime: 30_000,
  });

  return {
    rows: enabled ? (result.data?.items ?? []) : [],
    // Typing, or waiting for the server.
    searching:
      text.trim().length >= MIN_LENGTH &&
      (q !== text.trim() || result.isFetching),
    failed: enabled && result.isError,
  };
};
