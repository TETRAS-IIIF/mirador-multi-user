import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Project } from '../../projects/types/types';
import { getAnnotationCanvasId } from '../annotationUtils';
import { CanvasNames, resolveCanvasNames } from '../regionPreview';
import { Annotation } from '../types';

export const canvasKey = (projectId: string | number, canvasId: string) =>
  `${projectId}\u0000${canvasId}`;

/**
 * Canvas and manifest labels of the annotations shown, by project and
 * canvas. Manifests are fetched once each (cached), only for the canvases
 * of the current page.
 */
export const useCanvasNames = (
  annotations: Annotation[],
  projects: Map<string, Project>,
): Map<string, CanvasNames> => {
  const wanted = useMemo(() => {
    const seen = new Map<string, { projectId: string; canvasId: string }>();
    for (const anno of annotations) {
      const canvasId = getAnnotationCanvasId(anno);
      if (!canvasId) continue;
      const projectId = String(anno.projectId);
      seen.set(canvasKey(projectId, canvasId), { projectId, canvasId });
    }
    return [...seen.entries()];
  }, [annotations]);

  const results = useQueries({
    queries: wanted.map(([, { projectId, canvasId }]) => ({
      queryKey: ['canvas-names', projectId, canvasId],
      queryFn: () => resolveCanvasNames(canvasId, projects.get(projectId)),
      staleTime: Infinity,
      retry: false,
    })),
  });

  return useMemo(() => {
    const names = new Map<string, CanvasNames>();
    wanted.forEach(([key], i) => {
      const data = results[i]?.data;
      if (data) names.set(key, data);
    });
    return names;
  }, [wanted, results]);
};
