/**
 * The annotation to show once a project opens from the annotations page.
 * Kept briefly in memory: the project view takes it when Mirador starts.
 */

export interface AnnotationToShow {
  id: string;
  canvasId: string;
  target: unknown;
}

/** A request older than this is dropped (the project did not open). */
const MAX_AGE_MS = 60_000;

let pending: {
  projectId: number;
  annotation: AnnotationToShow;
  at: number;
} | null = null;

export function setPendingAnnotation(
  projectId: number,
  annotation: AnnotationToShow,
) {
  pending = { projectId, annotation, at: Date.now() };
}

/** The annotation to show in this project, once; null when none. */
export function takePendingAnnotation(
  projectId: number,
): AnnotationToShow | null {
  const found = pending;
  pending = null;
  if (!found || found.projectId !== projectId) return null;
  if (Date.now() - found.at > MAX_AGE_MS) return null;
  return found.annotation;
}
