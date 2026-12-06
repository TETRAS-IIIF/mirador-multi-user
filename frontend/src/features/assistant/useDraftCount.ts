import { useCallback, useEffect, useState } from 'react';
import { countAnnotations } from '../mirador/api/annotationApi.ts';

/** Drafts of the project waiting for review (header badge), refreshed after each answer. */
export function useDraftCount(projectId: number | undefined, running: boolean) {
  const [draftCount, setDraftCount] = useState(0);
  const updateDraftCount = useCallback(() => {
    // Outside projects: no badge.
    if (projectId === undefined) {
      setDraftCount(0);
      return;
    }
    countAnnotations({ projectId, status: 'draft' })
      .then(({ count }) => setDraftCount(count))
      .catch(() => undefined);
  }, [projectId]);
  useEffect(() => {
    if (!running) updateDraftCount();
  }, [running, updateDraftCount]);
  return { draftCount, updateDraftCount };
}
