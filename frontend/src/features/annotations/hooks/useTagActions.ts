import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { updateAnnotation } from '../../mirador/api/annotationApi';
import { toContent } from '../annotationUtils';
import { ContentChange, showContentUndoToast } from '../reviewUndo';
import { changeTags } from '../tagEdit';
import { Annotation } from '../types';

/**
 * Adds and removes tags on annotations, then reloads the results. A toast
 * offers to put the previous tags back for 10 seconds.
 */
export const useTagActions = (onDone: () => unknown) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const applyTags = useCallback(
    async (annos: Annotation[], add: string[], remove: string[]) => {
      const changes = annos
        .filter((a) => a.id)
        .map((anno) => ({
          anno,
          before: toContent(anno),
          next: changeTags(toContent(anno), add, remove),
        }))
        .filter(
          (
            c,
          ): c is {
            anno: Annotation;
            before: Record<string, any>;
            next: Record<string, any>;
          } => c.next !== null,
        );
      if (changes.length === 0) return { done: 0, failed: 0 };
      setBusy(true);
      try {
        const results = await Promise.allSettled(
          changes.map(({ anno, next }) =>
            updateAnnotation(Number(anno.projectId), String(anno.id), {
              content: next,
              expectedVersion: anno['mmu:version'],
            }),
          ),
        );
        const undoable: ContentChange[] = [];
        results.forEach((r, i) => {
          if (r.status === 'rejected') console.error(r.reason);
          else {
            const { anno, before } = changes[i];
            undoable.push({
              projectId: Number(anno.projectId),
              id: String(anno.id),
              before,
              saved: r.value,
            });
          }
        });
        const done = undoable.length;
        const failed = results.length - done;
        if (done) {
          showContentUndoToast(
            t('annotations.tagEdit.updated', { count: done }),
            undoable,
            t,
            onDone,
          );
        }
        if (failed)
          toast.error(t('annotations.tagEdit.failed', { count: failed }));
        await onDone();
        return { done, failed };
      } finally {
        setBusy(false);
      }
    },
    [onDone, t],
  );

  return { applyTags, busy };
};
