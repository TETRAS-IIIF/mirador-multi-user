import { ModelReviewStats } from '../mirador/api/annotationApi';

/** Share of reviewed drafts that were kept (as they were or edited). */
export const acceptanceRate = (s: ModelReviewStats): number | null => {
  const reviewed = s.accepted + s.edited + s.rejected;
  return reviewed === 0 ? null : (s.accepted + s.edited) / reviewed;
};

/** Rejection reasons, most frequent first. */
export const topReasons = (s: ModelReviewStats, max = 3) =>
  Object.entries(s.reasons)
    .sort(([, a], [, b]) => b - a)
    .slice(0, max);
