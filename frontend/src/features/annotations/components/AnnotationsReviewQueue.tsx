import { type ReactNode, useCallback, useMemo } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Project } from '../../projects/types/types';
import { getAnnotationCanvasId, toContent } from '../annotationUtils';
import { canvasKey, useCanvasNames } from '../hooks/useCanvasNames';
import type { ReviewItem } from '../hooks/useReviewQueue';
import { type AnnotationRegion, resolveCanvasPreview } from '../regionPreview';
import { Annotation } from '../types';
import { AnnotationRegionPreview } from './AnnotationRegionPreview';
import { useReviewLayout } from '../hooks/useReviewLayout';
import { ReviewQueue } from './ReviewQueue';

interface AnnotationsReviewQueueProps {
  /** The drafts of the current page of results. */
  annotations: Annotation[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  loading: boolean;
  userProjects: Project[];
  /** Projects where the user may accept and reject (ids as strings). */
  writable: Set<string>;
  /** Reloads the results. */
  onChanged: () => unknown;
  /** Opens the project on the annotation (O). */
  onOpen: (annotation: Annotation) => void;
  /** Another part of the page has the keyboard. */
  keyboard: boolean;
  /** Shown when there is no draft. */
  emptyState?: ReactNode;
}

/**
 * The "To review" tab of the annotations page: the review queue on the
 * drafts the filters find, with the region of the focused one beside it.
 */
export function AnnotationsReviewQueue({
  annotations,
  total,
  page,
  pageSize,
  onPageChange,
  loading,
  userProjects,
  writable,
  onChanged,
  onOpen,
  keyboard,
  emptyState,
}: AnnotationsReviewQueueProps) {
  const { t } = useTranslation();
  const [layout, setLayout] = useReviewLayout();
  const projects = useMemo(
    () => new Map(userProjects.map((p) => [String(p.id), p])),
    [userProjects],
  );
  const canvasNames = useCanvasNames(annotations, projects);

  const byKey = useMemo(
    () =>
      new Map(annotations.map((a) => [`${a.projectId}:${String(a.id)}`, a])),
    [annotations],
  );
  const items = useMemo<ReviewItem[]>(
    () =>
      annotations
        .filter((a) => a.id)
        .map((a) => {
          const canvasId = getAnnotationCanvasId(a) ?? '';
          const names = canvasNames.get(canvasKey(a.projectId, canvasId));
          return {
            projectId: Number(a.projectId),
            id: String(a.id),
            content: toContent(a),
            version: a['mmu:version'],
            canvasId,
            fromAssistant: a.mmu?.origin === 'ai',
            provenance: a.mmu,
            context: [a.projectName, names?.manifest, names?.canvas]
              .filter(Boolean)
              .join(' · '),
            project: projects.get(String(a.projectId)),
          };
        }),
    [annotations, canvasNames, projects],
  );

  const annotationOf = useCallback(
    (item: ReviewItem) => byKey.get(`${item.projectId}:${item.id}`),
    [byKey],
  );
  // Crops are looked for in each item's project manifests.
  const projectOfRegion = useMemo(() => {
    const map = new Map<string, Project | undefined>();
    for (const item of items) map.set(item.canvasId, item.project);
    return map;
  }, [items]);
  const resolvePreview = useCallback(
    (region: AnnotationRegion) =>
      resolveCanvasPreview(
        region,
        region.canvasId ? projectOfRegion.get(region.canvasId) : undefined,
      ),
    [projectOfRegion],
  );

  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <ReviewQueue
      items={items}
      title={t('reviewQueue.title', { count: total })}
      loading={loading}
      onChanged={() => onChanged()}
      onShow={(item) => {
        const anno = annotationOf(item);
        if (anno) onOpen(anno);
      }}
      showLabel={t('annotations.panel.open')}
      sx={{ flex: 1, minHeight: 240 }}
      layout={layout}
      onLayoutChange={setLayout}
      resolvePreview={resolvePreview}
      canEdit={(item) => writable.has(String(item.projectId))}
      keyboard={keyboard}
      emptyState={emptyState}
      detail={(item) => {
        const anno = annotationOf(item);
        return anno ? (
          <AnnotationRegionPreview anno={anno} project={item.project} />
        ) : null;
      }}
      footer={
        pages > 1 && (
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center', justifyContent: 'center' }}
          >
            <Button
              disabled={page === 0}
              onClick={() => onPageChange(page - 1)}
            >
              {t('reviewQueue.previousPage')}
            </Button>
            <Typography variant="body2">
              {t('reviewQueue.page', { page: page + 1, pages })}
            </Typography>
            <Button
              disabled={page >= pages - 1}
              onClick={() => onPageChange(page + 1)}
            >
              {t('reviewQueue.nextPage')}
            </Button>
          </Stack>
        )
      }
    />
  );
}
