import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { toContent } from '../annotationUtils.ts';
import { Annotation } from '../types.ts';
import { AnnotationEditModal } from './AnnotationEditModal.tsx';
import {
  AnnotationApiError,
  getAnnotation,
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

/** The annotation as saved by someone else, loaded after a conflict. */
interface Latest {
  /** Which annotation (`projectId/id`) it belongs to. */
  key: string;
  content: Record<string, unknown>;
  /** Its `mmu:version`: the next save overwrites this version. */
  version?: string;
  /** The user has not chosen yet what to do about it. */
  pending: boolean;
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
  // dialog): a new object would reset the editor and lose the edits. Keyed
  // on the content, as some callers build a new annotation object on every
  // render (the review queue).
  const contentJson = annotation ? JSON.stringify(toContent(annotation)) : null;
  const editedContent = useMemo(
    () =>
      contentJson ? (JSON.parse(contentJson) as Record<string, any>) : null,
    [contentJson],
  );

  const key = annotation ? `${annotation.projectId}/${annotation.id}` : null;
  const [latest, setLatest] = useState<Latest | null>(null);
  // Forget it once the dialog closes, so reopening starts afresh.
  if (annotation === null && latest !== null) setLatest(null);
  const current = latest?.key === key ? latest : null;
  const conflict = useMemo(
    () => (current?.pending ? toContent(current.content) : null),
    [current],
  );

  /**
   * Resolves once saved, or with `false` after a conflict (the other version
   * is then offered in the editor); rejects with the message to show.
   */
  const handleSave = async (
    edited: Record<string, any>,
    accept = false,
  ): Promise<boolean | void> => {
    if (!annotation || !key) return;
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
          // After a conflict, the version loaded then: saving overwrites it.
          expectedVersion: current
            ? current.version
            : annotation['mmu:version'],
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
      if (!(e instanceof AnnotationApiError && e.status === 409)) {
        throw new Error(t('annotations.errors.saveFailed'), { cause: e });
      }
      onChanged?.();
      // Load their version, so the user can choose without reopening.
      let row;
      try {
        row = await getAnnotation(
          Number(annotation.projectId),
          String(annotation.id),
        );
      } catch (loadError) {
        console.error(loadError);
        throw new Error(t('annotations.errors.changedMeanwhileKeepEdits'), {
          cause: loadError,
        });
      }
      const version = row.content['mmu:version'];
      setLatest({
        key,
        content: row.content,
        version: typeof version === 'string' ? version : undefined,
        pending: true,
      });
      return false;
    }
  };

  return (
    <AnnotationEditModal
      open={annotation !== null}
      annotation={editedContent}
      annotationId={annotation?.id ?? null}
      onClose={onClose}
      conflict={conflict}
      onConflictResolved={() =>
        setLatest((l) => (l ? { ...l, pending: false } : l))
      }
      onSave={(edited) => handleSave(edited)}
      onSaveAndAccept={
        canAccept && annotation?.mmu?.status === 'draft'
          ? (edited) => handleSave(edited, true)
          : undefined
      }
    />
  );
};
