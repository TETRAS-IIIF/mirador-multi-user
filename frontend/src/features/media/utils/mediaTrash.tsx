import toast from 'react-hot-toast';
import type { TFunction } from 'i18next';
import { restoreMedia } from '../api/bulkMedia.ts';
import { runWithLimit } from './bulkMedia.ts';
import { showUndoToast } from '../../annotations/reviewUndo.tsx';

/** Brings deleted media back, a few at a time: how many came back or not. */
export const restoreMedias = async (mediaIds: number[]) => {
  const results = await runWithLimit(mediaIds, restoreMedia);
  const failed = results.filter((result) => !result.ok);
  failed.forEach((result) => console.error(!result.ok && result.error));
  return { done: results.length - failed.length, failed: failed.length };
};

/**
 * After media were deleted (moved to the trash): "N media deleted" with an
 * Undo button for 10 seconds. Undo restores them, then runs `onRestored`
 * (e.g. reload the list).
 */
export const showMediaDeleteUndo = (
  mediaIds: number[],
  t: TFunction,
  onRestored: () => unknown,
) => {
  if (mediaIds.length === 0) return;
  showUndoToast(
    t('mediaBulk.deleteDone', { count: mediaIds.length }),
    async () => {
      const { done, failed } = await restoreMedias(mediaIds);
      if (done) toast.success(t('mediaBulk.restored', { count: done }));
      if (failed) {
        toast.error(t('mediaBulk.restoreFailed', { count: failed }));
      }
      await onRestored();
    },
    t,
  );
};
