import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RejectionReason } from '../../mirador/api/annotationApi';
import { reviewWithUndo } from '../reviewUndo';
import { Annotation } from '../types';

export const isDraft = (anno: Annotation) => anno.mmu?.status === 'draft';

/**
 * Accept (publish) or reject assistant drafts from the annotations page,
 * one by one or in bulk (one request per project), then reload the results.
 * A toast offers to undo for 10 seconds.
 */
export const useDraftActions = (onDone: () => unknown) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (
      annos: Annotation[],
      action: 'accept' | 'reject',
      rejection: { reason?: RejectionReason; comment?: string } = {},
    ) => {
      const drafts = annos.filter((a) => isDraft(a) && a.id);
      if (drafts.length === 0) return { done: 0, failed: 0 };
      setBusy(true);
      try {
        const outcome = await reviewWithUndo(
          action,
          drafts.map((a) => ({
            projectId: Number(a.projectId),
            id: String(a.id),
          })),
          { t, onChanged: onDone, ...rejection },
        );
        return { done: outcome.done.length, failed: outcome.failed.length };
      } finally {
        setBusy(false);
      }
    },
    [onDone, t],
  );

  const accept = useCallback(
    (annos: Annotation[]) => run(annos, 'accept'),
    [run],
  );

  const reject = useCallback(
    (
      annos: Annotation[],
      rejection: { reason?: RejectionReason; comment?: string } = {},
    ) => run(annos, 'reject', rejection),
    [run],
  );

  return { accept, reject, busy };
};
