import { useCallback, useEffect, useState } from 'react';
import {
  acceptAnnotation,
  type AnnotationRow,
  listAnnotations,
} from '../mirador/api/annotationApi.ts';
import { uncertainty } from './uncertainty.ts';

/**
 * Publishing a batch's drafts (root_repo_claude#31, "easy batch
 * post-editing"). Publishing is always the user's own click, sent with MMU's
 * normal client: MMU refuses accept / publish from the assistant.
 */

/** Whether the assistant flagged the draft as uncertain. */
export const isUncertain = (row: Pick<AnnotationRow, 'content'>) =>
  uncertainty(row.content ?? {}) !== null;

/** A batch's drafts, split into sure and uncertain ones. */
export type BatchSummary = {
  drafts: AnnotationRow[];
  sure: AnnotationRow[];
  uncertain: AnnotationRow[];
};

export function summarizeDrafts(drafts: AnnotationRow[]): BatchSummary {
  const sure: AnnotationRow[] = [];
  const uncertain: AnnotationRow[] = [];
  for (const draft of drafts) {
    (isUncertain(draft) ? uncertain : sure).push(draft);
  }
  return { drafts, sure, uncertain };
}

export type PublishResult = { published: number; failed: number };

const PARALLEL = 4;

/**
 * Publishes drafts one by one (a few at a time) with the user's own client.
 * Each draft is accepted on its own, so one failure leaves the others alone.
 */
export async function publishDrafts(
  projectId: number,
  ids: string[],
): Promise<PublishResult> {
  let published = 0;
  let failed = 0;
  for (let i = 0; i < ids.length; i += PARALLEL) {
    const results = await Promise.allSettled(
      ids.slice(i, i + PARALLEL).map((id) => acceptAnnotation(projectId, id)),
    );
    for (const result of results) {
      if (result.status === 'fulfilled') published += 1;
      else {
        failed += 1;
        console.error(result.reason);
      }
    }
  }
  return { published, failed };
}

/** Ids among `ids` that are still drafts of the project (and batch). */
export async function stillDrafts(
  projectId: number,
  ids: string[],
  batchId?: number | null,
): Promise<string[]> {
  const rows = await listAnnotations({
    projectId,
    status: 'draft',
    ...(batchId != null ? { batchId } : {}),
  });
  const waiting = new Set(rows.map((r) => r.id));
  return ids.filter((id) => waiting.has(id));
}

/** The drafts still waiting in a batch, reloaded on demand. */
export function useBatchSummary(
  projectId: number | undefined,
  batchId: number | null | undefined,
) {
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (projectId === undefined || batchId == null) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    setError(false);
    listAnnotations({ projectId, status: 'draft', batchId })
      .then((rows) => {
        if (!cancelled) setSummary(summarizeDrafts(rows));
      })
      .catch((e) => {
        console.error(e);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, batchId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { summary, error, reload };
}
