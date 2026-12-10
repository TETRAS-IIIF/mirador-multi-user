import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { getAnnotation } from '../../mirador/api/annotationApi.ts';
import { showAnnotationWhenReady } from '../../assistant/viewerBridge.ts';
import { canvasOfPage } from '../../assistant/reviewQueue.ts';

interface UseAnnotationFromUrlParams {
  /** The annotation asked for in the address (`?annotation=`). */
  annotationId?: string;
  /** The project in the address (`/app/projects/:projectId`). */
  routeProjectId?: number;
  /** The project whose workspace is open. */
  openProjectId?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
}

/**
 * Once the project of the address is open, goes to the annotation it names
 * (`/app/projects/:id?annotation=<id>`): its canvas, zoomed on its region and
 * selected, as "Show" (O) does from the Annotations page. Once per address.
 */
export const useAnnotationFromUrl = ({
  annotationId,
  routeProjectId,
  openProjectId,
  viewer,
}: UseAnnotationFromUrlParams) => {
  const { t } = useTranslation();
  /** The `project:annotation` already shown. */
  const shownRef = useRef<string | null>(null);

  useEffect(() => {
    if (!annotationId) shownRef.current = null;
  }, [annotationId]);

  useEffect(() => {
    if (!annotationId || openProjectId === undefined) return;
    if (openProjectId !== routeProjectId || !viewer?.store) return;
    const key = `${openProjectId}:${annotationId}`;
    if (shownRef.current === key) return;
    shownRef.current = key;
    getAnnotation(openProjectId, annotationId)
      .then((row) =>
        showAnnotationWhenReady(viewer, {
          id: row.id,
          canvasId: canvasOfPage(row.annotationPageId),
          target: row.content.target,
        }),
      )
      .catch((error) => {
        console.error(error);
        toast.error(t('annotationNotAvailable'));
      });
  }, [annotationId, routeProjectId, openProjectId, viewer, t]);
};
