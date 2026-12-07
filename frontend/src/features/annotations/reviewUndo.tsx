import { Box, Button } from '@mui/material';
import toast from 'react-hot-toast';
import type { TFunction } from 'i18next';
import {
  type AnnotationRow,
  MAX_REVIEW_ACTION_IDS,
  type RejectionReason,
  type ReviewAction,
  type ReviewActionResult,
  reviewActions,
  updateAnnotation,
} from '../mirador/api/annotationApi';

/** How long the "… Undo" toast stays. */
export const UNDO_TOAST_MS = 10_000;

/** An annotation a review action applies to. */
export type ReviewTarget = { projectId: number; id: string };

export type ReviewOutcome = {
  /** Per id that worked, with its project and what the server returned. */
  done: (ReviewTarget & { annotation?: AnnotationRow; rejected?: boolean })[];
  /** Per id that failed (gone, changed meanwhile, not a draft…). */
  failed: (ReviewTarget & { status: number; message: string })[];
};

/**
 * Applies one review action to annotations of one or more projects: one
 * request per project (and per 500 ids), each id succeeding on its own.
 */
export async function applyReviewAction(
  action: ReviewAction,
  targets: ReviewTarget[],
  options: {
    reason?: RejectionReason;
    comment?: string;
    expectedVersions?: Record<string, string>;
  } = {},
): Promise<ReviewOutcome> {
  const outcome: ReviewOutcome = { done: [], failed: [] };
  const byProject = new Map<number, string[]>();
  for (const { projectId, id } of targets) {
    byProject.set(projectId, [...(byProject.get(projectId) ?? []), id]);
  }
  for (const [projectId, ids] of byProject) {
    for (let i = 0; i < ids.length; i += MAX_REVIEW_ACTION_IDS) {
      const chunk = ids.slice(i, i + MAX_REVIEW_ACTION_IDS);
      let results: ReviewActionResult[];
      try {
        ({ results } = await reviewActions(projectId, action, chunk, options));
      } catch (error) {
        console.error(error);
        const status = (error as { status?: number })?.status ?? 0;
        results = chunk.map((id) => ({
          id,
          ok: false,
          status,
          message: String(error),
        }));
      }
      for (const result of results) {
        if (result.ok) {
          outcome.done.push({
            projectId,
            id: result.id,
            annotation: result.annotation,
            rejected: result.rejected,
          });
        } else {
          outcome.failed.push({ projectId, ...result });
        }
      }
    }
  }
  return outcome;
}

/** The action that undoes `action` on what it changed. */
export function undoAction(action: ReviewAction): ReviewAction {
  switch (action) {
    case 'accept':
      return 'unaccept';
    case 'unaccept':
      return 'accept';
    case 'reject':
    case 'delete':
      return 'restore';
    case 'restore':
      return 'delete';
  }
}

/** Undoes a review action on the annotations it changed. */
export function undoReviewAction(action: ReviewAction, outcome: ReviewOutcome) {
  const inverse = undoAction(action);
  // An accept is undone only if nobody saved the annotation since.
  const expectedVersions: Record<string, string> = {};
  if (inverse === 'unaccept') {
    for (const done of outcome.done) {
      const version = done.annotation?.content?.['mmu:version'];
      if (version !== undefined) expectedVersions[done.id] = String(version);
    }
  }
  return applyReviewAction(
    inverse,
    outcome.done.map(({ projectId, id }) => ({ projectId, id })),
    inverse === 'unaccept' ? { expectedVersions } : {},
  );
}

/**
 * A toast with a message and an Undo button, for 10 seconds. The button
 * runs `onUndo` once and closes the toast.
 */
export function showUndoToast(
  message: string,
  onUndo: () => Promise<unknown> | unknown,
  t: TFunction,
) {
  return toast(
    (shown) => (
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
        data-testid="undo-toast"
      >
        <span>{message}</span>
        <Button
          size="small"
          onClick={() => {
            toast.dismiss(shown.id);
            void onUndo();
          }}
        >
          {t('reviewUndo.undo')}
        </Button>
      </Box>
    ),
    { duration: UNDO_TOAST_MS },
  );
}

/** Message keys for each action: what was done, and what failed. */
const MESSAGES: Record<ReviewAction, { done: string; failed: string }> = {
  accept: {
    done: 'annotations.review.accepted',
    failed: 'annotations.review.acceptFailed',
  },
  unaccept: {
    done: 'reviewUndo.unaccepted',
    failed: 'reviewUndo.unacceptFailed',
  },
  reject: {
    done: 'annotations.review.rejected',
    failed: 'annotations.review.rejectFailed',
  },
  delete: { done: 'reviewUndo.deleted', failed: 'reviewUndo.deleteFailed' },
  restore: { done: 'reviewUndo.restored', failed: 'reviewUndo.restoreFailed' },
};

/** Reports an undo: what came back, and what could not. */
async function reportUndo(
  action: ReviewAction,
  outcome: ReviewOutcome,
  t: TFunction,
  onChanged?: (outcome: ReviewOutcome) => unknown,
) {
  const undone = await undoReviewAction(action, outcome);
  if (undone.done.length) {
    toast.success(t('reviewUndo.undone', { count: undone.done.length }));
  }
  if (undone.failed.length) {
    undone.failed.forEach((f) => console.error(f.message));
    toast.error(t('reviewUndo.undoFailed', { count: undone.failed.length }));
  }
  await onChanged?.(undone);
}

/**
 * Applies a review action, then tells the user what happened: a toast with
 * Undo for what worked, an error toast for what failed. `onChanged` runs
 * after the action and again after an undo.
 */
export async function reviewWithUndo(
  action: ReviewAction,
  targets: ReviewTarget[],
  {
    t,
    onChanged,
    reason,
    comment,
  }: {
    t: TFunction;
    onChanged?: (outcome: ReviewOutcome) => unknown;
    reason?: RejectionReason;
    comment?: string;
  },
): Promise<ReviewOutcome> {
  const outcome = await applyReviewAction(action, targets, {
    reason,
    comment,
  });
  const keys = MESSAGES[action];
  if (outcome.done.length) {
    showUndoToast(
      t(keys.done, { count: outcome.done.length }),
      () => reportUndo(action, outcome, t, onChanged),
      t,
    );
  }
  if (outcome.failed.length) {
    outcome.failed.forEach((f) => console.error(f.message));
    toast.error(t(keys.failed, { count: outcome.failed.length }));
  }
  await onChanged?.(outcome);
  return outcome;
}

/** A content change that can be put back: before, and the saved row. */
export type ContentChange = {
  projectId: number;
  id: string;
  before: Record<string, unknown>;
  saved: AnnotationRow;
};

/**
 * Puts back the content of annotations changed by a tag or text edit, each
 * only if nobody saved it since (version check).
 */
export async function undoContentChanges(changes: ContentChange[]) {
  const results = await Promise.allSettled(
    changes.map(({ projectId, id, before, saved }) => {
      const version = saved.content?.['mmu:version'];
      return updateAnnotation(projectId, id, {
        content: before,
        ...(version !== undefined ? { expectedVersion: String(version) } : {}),
      });
    }),
  );
  const failed = results.filter((r) => r.status === 'rejected');
  failed.forEach((r) => console.error((r as PromiseRejectedResult).reason));
  return { done: results.length - failed.length, failed: failed.length };
}

/** Toast with Undo after a content change (e.g. tags) on annotations. */
export function showContentUndoToast(
  message: string,
  changes: ContentChange[],
  t: TFunction,
  onChanged?: () => unknown,
) {
  if (changes.length === 0) return;
  showUndoToast(
    message,
    async () => {
      const { done, failed } = await undoContentChanges(changes);
      if (done) toast.success(t('reviewUndo.undone', { count: done }));
      if (failed) toast.error(t('reviewUndo.undoFailed', { count: failed }));
      await onChanged?.();
    },
    t,
  );
}
