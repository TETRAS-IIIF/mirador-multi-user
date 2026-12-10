import { projectPath } from '../../routes/appPaths.ts';
import type { DraftQueueFilters } from './components/DraftReviewDialog.tsx';

/**
 * A project's docked review queue, in its address:
 * `/app/projects/:id?review=1&batch=12&uncertain=1&tag=…&reviewCanvas=…`.
 * (`canvas` is already the canvas the viewer shows.) Back/forward, a reload
 * or a shared link open the queue with the same filters.
 */
export type ProjectReview = Partial<DraftQueueFilters>;

const REVIEW_KEYS = ['review', 'batch', 'uncertain', 'tag', 'reviewCanvas'];

/** The queue the address opens, or null when it opens none. */
export const parseProjectReview = (
  params: URLSearchParams,
): ProjectReview | null => {
  if (params.get('review') !== '1') return null;
  const review: ProjectReview = {};
  const batch = params.get('batch');
  if (batch && /^[1-9]\d*$/.test(batch)) review.batch = batch;
  if (params.get('uncertain') === '1') review.uncertainOnly = true;
  const tag = params.get('tag');
  if (tag) review.tag = tag;
  const canvas = params.get('reviewCanvas');
  if (canvas) review.canvas = canvas;
  return review;
};

/** `params` with this queue (or none), the other values kept. */
export const withProjectReview = (
  params: URLSearchParams,
  review: ProjectReview | null,
): URLSearchParams => {
  const next = new URLSearchParams(params);
  REVIEW_KEYS.forEach((key) => next.delete(key));
  if (!review) return next;
  next.set('review', '1');
  if (review.batch) next.set('batch', review.batch);
  if (review.uncertainOnly) next.set('uncertain', '1');
  if (review.tag) next.set('tag', review.tag);
  if (review.canvas) next.set('reviewCanvas', review.canvas);
  return next;
};

/** The address of a project with its review queue open. */
export const projectReviewUrl = (projectId: number, review: ProjectReview) =>
  `${projectPath(projectId)}?${withProjectReview(new URLSearchParams(), review)}`;

/** The queue's filters for a job's batch (or all drafts). */
export const reviewOfBatch = ({
  batchId,
  uncertain,
}: {
  batchId?: number;
  uncertain?: boolean;
}): ProjectReview => ({
  ...(batchId !== undefined ? { batch: String(batchId) } : {}),
  ...(uncertain ? { uncertainOnly: true } : {}),
});
