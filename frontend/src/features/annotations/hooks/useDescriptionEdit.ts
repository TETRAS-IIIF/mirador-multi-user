import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import {
  AnnotationApiError,
  updateAnnotation,
} from '../../mirador/api/annotationApi';
import { toContent } from '../annotationUtils';
import { withDescription } from '../descriptionEdit';
import { Annotation } from '../types';

/**
 * Saves the description edited in the preview panel, as the edit dialog
 * saves an annotation (same call, same version check), then reloads.
 * Resolves to true when the editor can close (saved, or changed meanwhile).
 */
export const useDescriptionEdit = (onDone: () => unknown) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const saveDescription = useCallback(
    async (anno: Annotation, text: string): Promise<boolean> => {
      const content = withDescription(toContent(anno), text);
      if (!anno.id || !content) return false;
      setBusy(true);
      try {
        await updateAnnotation(Number(anno.projectId), String(anno.id), {
          content,
          expectedVersion: anno['mmu:version'],
        });
        toast.success(t('annotations.saveSuccess'));
        await onDone();
        return true;
      } catch (e) {
        console.error(e);
        const conflict = e instanceof AnnotationApiError && e.status === 409;
        toast.error(
          t(
            conflict
              ? 'annotations.errors.changedMeanwhile'
              : 'annotations.errors.saveFailed',
          ),
        );
        // Changed meanwhile: show the other version rather than overwrite it.
        if (conflict) await onDone();
        return conflict;
      } finally {
        setBusy(false);
      }
    },
    [onDone, t],
  );

  return { saveDescription, busy };
};
