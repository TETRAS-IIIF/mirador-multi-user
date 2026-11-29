import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAnnotationId } from '../annotationUtils';
import { Annotation } from '../types';

type Pending =
  | { kind: 'first' }
  | { kind: 'last' }
  /** After accept/reject/edit of `id` at `index`: move on to the next one. */
  | { kind: 'after'; id: string; index: number };

interface Paging {
  page: number;
  pageSize: number;
  total: number;
  setPage: (page: number) => void;
}

/**
 * The annotation shown in the side panel, and moving through the results
 * (across pages) while reviewing.
 */
export const useFocusedAnnotation = (
  annotations: Annotation[],
  { page, pageSize, total, setPage }: Paging,
) => {
  const ids = useMemo(
    () => annotations.map((a, i) => getAnnotationId(a, i)),
    [annotations],
  );
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const lastIndex = useRef(0);
  const pending = useRef<Pending | null>(null);

  const index = focusedId === null ? -1 : ids.indexOf(focusedId);
  if (index >= 0) lastIndex.current = index;

  // New results: apply what was waiting for them, or keep the position.
  useEffect(() => {
    const wanted = pending.current;
    if (ids.length === 0) {
      if (!wanted || wanted.kind === 'after') setFocusedId(null);
      return;
    }
    if (wanted?.kind === 'first') {
      pending.current = null;
      setFocusedId(ids[0]);
      return;
    }
    if (wanted?.kind === 'last') {
      pending.current = null;
      setFocusedId(ids[ids.length - 1]);
      return;
    }
    if (wanted?.kind === 'after') {
      pending.current = null;
      // Still listed (e.g. accepted in "All"): next one; gone: same place.
      const stillThere = ids.indexOf(wanted.id);
      const next = stillThere >= 0 ? stillThere + 1 : wanted.index;
      setFocusedId(ids[Math.min(next, ids.length - 1)]);
      return;
    }
    setFocusedId((current) => {
      if (current === null || ids.includes(current)) return current;
      return ids[Math.min(lastIndex.current, ids.length - 1)];
    });
  }, [ids]);

  const hasNextPage = (page + 1) * pageSize < total;

  const next = useCallback(() => {
    if (ids.length === 0) return;
    if (index < 0) {
      setFocusedId(ids[0]);
    } else if (index < ids.length - 1) {
      setFocusedId(ids[index + 1]);
    } else if (hasNextPage) {
      pending.current = { kind: 'first' };
      setPage(page + 1);
    }
  }, [ids, index, hasNextPage, page, setPage]);

  const previous = useCallback(() => {
    if (ids.length === 0) return;
    if (index > 0) {
      setFocusedId(ids[index - 1]);
    } else if (index < 0) {
      setFocusedId(ids[0]);
    } else if (page > 0) {
      pending.current = { kind: 'last' };
      setPage(page - 1);
    }
  }, [ids, index, page, setPage]);

  /** Call before reloading after an action on the focused annotation. */
  const moveOnAfterChange = useCallback(() => {
    if (focusedId !== null && index >= 0) {
      pending.current = { kind: 'after', id: focusedId, index };
    }
  }, [focusedId, index]);

  return {
    focusedId: index >= 0 ? focusedId : null,
    focused: index >= 0 ? annotations[index] : undefined,
    index,
    /** Position in all the results, not only this page. */
    position: { index: page * pageSize + Math.max(index, 0), total },
    focus: setFocusedId,
    close: useCallback(() => setFocusedId(null), []),
    next,
    previous,
    moveOnAfterChange,
  };
};
