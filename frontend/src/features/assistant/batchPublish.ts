import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import type { TFunction } from 'i18next';
import {
  type AnnotationRow,
  listAnnotations,
} from '../mirador/api/annotationApi.ts';
import {
  applyReviewAction,
  showUndoToast,
  undoReviewAction,
} from '../annotations/reviewUndo.tsx';
import { confidenceOf } from '../annotations/confidence.ts';
import { uncertainty } from './uncertainty.ts';

/**
 * Publishing a batch's drafts (root_repo_claude#31, "easy batch
 * post-editing"). Publishing is always the user's own click, sent with MMU's
 * normal client: MMU refuses accept / publish from the assistant.
 */

/** Whether the assistant flagged the draft as uncertain. */
export const isUncertain = (row: Pick<AnnotationRow, 'content'>) =>
  uncertainty(row.content ?? {}) !== null;

/**
 * Whether the draft can be published without a look: rated `high` by the
 * assistant. Drafts without a rating (written before ratings existed) keep
 * the old rule: sure unless flagged uncertain. A flagged draft is never sure.
 */
export const isSure = (row: Pick<AnnotationRow, 'content'>) => {
  if (isUncertain(row)) return false;
  const confidence = confidenceOf(row.content ?? {});
  return confidence === null || confidence === 'high';
};

/** A batch's drafts, split into sure and uncertain (not sure) ones. */
export type BatchSummary = {
  drafts: AnnotationRow[];
  sure: AnnotationRow[];
  uncertain: AnnotationRow[];
};

export function summarizeDrafts(drafts: AnnotationRow[]): BatchSummary {
  const sure: AnnotationRow[] = [];
  const uncertain: AnnotationRow[] = [];
  for (const draft of drafts) {
    (isSure(draft) ? sure : uncertain).push(draft);
  }
  return { drafts, sure, uncertain };
}

export type PublishResult = { published: number; failed: number };

/**
 * Publishes drafts in one request (per 500) with the user's own client; each
 * draft succeeds or fails on its own. What was published comes with an Undo
 * toast, which puts those drafts back to draft and then calls `onUndone`.
 */
export async function publishDrafts(
  projectId: number,
  ids: string[],
  { t, onUndone }: { t: TFunction; onUndone?: () => unknown },
): Promise<PublishResult> {
  const outcome = await applyReviewAction(
    'accept',
    ids.map((id) => ({ projectId, id })),
  );
  outcome.failed.forEach((f) => console.error(f.message));
  if (outcome.done.length) {
    showUndoToast(
      t('batchPublish.published', { count: outcome.done.length }),
      async () => {
        const undone = await undoReviewAction('accept', outcome);
        if (undone.done.length) {
          toast.success(t('reviewUndo.undone', { count: undone.done.length }));
        }
        if (undone.failed.length) {
          undone.failed.forEach((f) => console.error(f.message));
          toast.error(
            t('reviewUndo.undoFailed', { count: undone.failed.length }),
          );
        }
        await onUndone?.();
      },
      t,
    );
  }
  return { published: outcome.done.length, failed: outcome.failed.length };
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
