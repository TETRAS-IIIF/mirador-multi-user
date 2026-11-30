import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import {
  acceptAnnotation,
  deleteAnnotation,
  RejectionReason,
} from '../../mirador/api/annotationApi';
import { Annotation } from '../types';

export const isDraft = (anno: Annotation) => anno.mmu?.status === 'draft';

/**
 * Accept (publish) or reject (delete) assistant drafts from the annotations
 * page, one by one or in bulk, then reload the results.
 */
export const useDraftActions = (onDone: () => unknown) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (
      annos: Annotation[],
      action: (anno: Annotation) => Promise<unknown>,
      keys: { done: string; failed: string },
    ) => {
      const drafts = annos.filter((a) => isDraft(a) && a.id);
      if (drafts.length === 0) return { done: 0, failed: 0 };
      setBusy(true);
      try {
        const results = await Promise.allSettled(drafts.map(action));
        const failed = results.filter((r) => r.status === 'rejected').length;
        const done = results.length - failed;
        results.forEach((r) => {
          if (r.status === 'rejected') console.error(r.reason);
        });
        if (done) toast.success(t(keys.done, { count: done }));
        if (failed) toast.error(t(keys.failed, { count: failed }));
        await onDone();
        return { done, failed };
      } finally {
        setBusy(false);
      }
    },
    [onDone, t],
  );

  const accept = useCallback(
    (annos: Annotation[]) =>
      run(annos, (a) => acceptAnnotation(Number(a.projectId), String(a.id)), {
        done: 'annotations.review.accepted',
        failed: 'annotations.review.acceptFailed',
      }),
    [run],
  );

  const reject = useCallback(
    (
      annos: Annotation[],
      rejection: { reason?: RejectionReason; comment?: string } = {},
    ) =>
      run(
        annos,
        (a) => deleteAnnotation(Number(a.projectId), String(a.id), rejection),
        {
          done: 'annotations.review.rejected',
          failed: 'annotations.review.rejectFailed',
        },
      ),
    [run],
  );

  return { accept, reject, busy };
};
