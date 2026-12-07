import { useMemo } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { toContent } from '../annotationUtils.ts';
import { Annotation } from '../types.ts';
import { AnnotationEditModal } from './AnnotationEditModal.tsx';
import {
  AnnotationApiError,
  updateAnnotation,
} from '../../mirador/api/annotationApi.ts';

interface AnnotationEditDialogProps {
  /** The annotation being edited, or null when the dialog is closed. */
  annotation: Annotation | null;
  onClose: () => void;
  /** Something was saved (or changed elsewhere): reload. */
  onChanged?: () => void;
  /** The user may publish this draft. */
  canAccept?: boolean;
}

/** JSON editor for one annotation of the table; saves it alone. */
export const AnnotationEditDialog = ({
  annotation,
  onClose,
  onChanged,
  canAccept = false,
}: AnnotationEditDialogProps) => {
  const { t } = useTranslation();
  // Stable across re-renders (a reload after a conflict re-renders this
  // dialog): a new object would reset the editor and lose the edits.
  const editedContent = useMemo(
    () => (annotation ? toContent(annotation) : null),
    [annotation],
  );

  /** Resolves once saved; rejects with the message to show in the editor. */
  const handleSave = async (edited: Record<string, any>, accept = false) => {
    if (!annotation) return;
    if (!annotation.id) {
      throw new Error(t('annotations.errors.noAnnotationPageId'));
    }

    // Only this annotation is updated; its id cannot change.
    const content = {
      ...toContent(edited),
      id: annotation.id,
      motivation: edited.motivation ?? annotation.motivation ?? 'commenting',
    };

    try {
      await updateAnnotation(
        Number(annotation.projectId),
        String(annotation.id),
        {
          content,
          expectedVersion: annotation['mmu:version'],
          ...(accept ? { status: 'published' as const } : {}),
        },
      );
      toast.success(
        t(
          accept
            ? 'annotations.review.savedAndAccepted'
            : 'annotations.saveSuccess',
        ),
      );
      onChanged?.();
    } catch (e) {
      console.error(e);
      const conflict = e instanceof AnnotationApiError && e.status === 409;
      if (conflict) onChanged?.();
      throw new Error(
        t(
          conflict
            ? 'annotations.errors.changedMeanwhileKeepEdits'
            : 'annotations.errors.saveFailed',
        ),
        { cause: e },
      );
    }
  };

  return (
    <AnnotationEditModal
      open={annotation !== null}
      annotation={editedContent}
      annotationId={annotation?.id ?? null}
      onClose={onClose}
      onSave={(edited) => handleSave(edited)}
      onSaveAndAccept={
        canAccept && annotation?.mmu?.status === 'draft'
          ? (edited) => handleSave(edited, true)
          : undefined
      }
    />
  );
};
