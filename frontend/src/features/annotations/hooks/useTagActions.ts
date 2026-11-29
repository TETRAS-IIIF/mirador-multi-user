import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { updateAnnotation } from '../../mirador/api/annotationApi';
import { toContent } from '../annotationUtils';
import { changeTags } from '../tagEdit';
import { Annotation } from '../types';

/** Adds and removes tags on annotations, then reloads the results. */
export const useTagActions = (onDone: () => unknown) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const applyTags = useCallback(
    async (annos: Annotation[], add: string[], remove: string[]) => {
      const changes = annos
        .filter((a) => a.id)
        .map((anno) => ({
          anno,
          next: changeTags(toContent(anno), add, remove),
        }))
        .filter(
          (c): c is { anno: Annotation; next: Record<string, any> } =>
            c.next !== null,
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
        const failed = results.filter((r) => r.status === 'rejected').length;
        const done = results.length - failed;
        results.forEach((r) => {
          if (r.status === 'rejected') console.error(r.reason);
        });
        if (done)
          toast.success(t('annotations.tagEdit.updated', { count: done }));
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
