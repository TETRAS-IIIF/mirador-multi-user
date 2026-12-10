import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Portal,
  Stack,
  TextField,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  type AnnotationBatch,
  type AnnotationRow,
  listAnnotations,
  listBatches,
} from '../../mirador/api/annotationApi.ts';
import { ReviewQueue } from '../../annotations/components/ReviewQueue.tsx';
import { useReviewLayout } from '../../annotations/hooks/useReviewLayout.ts';
import type { ReviewItem } from '../../annotations/hooks/useReviewQueue.ts';
import {
  type AnnotationRegion,
  findCanvas,
  getCanvasPreview,
} from '../../annotations/regionPreview.ts';
import { usePanelWindow } from '../../../components/elements/RightSideBar/panelWindow.ts';
import { draftTags } from '../draftContent.ts';
import { refreshCanvas, showAnnotation } from '../viewerBridge.ts';
import { setShowDrafts } from '../draftsState.ts';
import { canvasLabel, canvasOfPage } from '../reviewQueue.ts';
import { isUncertain } from '../batchPublish.ts';
import { batchLabel } from '../batchLabel.ts';

/** Filters of the queue; '' is "all". */
export type DraftQueueFilters = {
  canvas: string;
  batch: string;
  tag: string;
  uncertainOnly: boolean;
};

const ALL = '';
const NO_FILTERS: DraftQueueFilters = {
  canvas: ALL,
  batch: ALL,
  tag: ALL,
  uncertainOnly: false,
};

type Props = {
  open: boolean;
  onClose: () => void;
  projectId: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  showDrafts: () => boolean;
  /** Called after drafts were accepted or rejected (e.g. to update counts). */
  onChanged?: () => void;
  /** Opens on one batch (e.g. from a finished job). */
  initialBatchId?: number;
  /** Opens on the uncertain drafts only. */
  initialUncertain?: boolean;
  /** Filters to open with (e.g. read from the address, later). */
  initialFilters?: Partial<DraftQueueFilters>;
};

/** Selects show "All" (the empty value) instead of an empty box. */
const showAll = {
  inputLabel: { shrink: true },
  select: { displayEmpty: true },
};

/** Waits this long on an item before the viewer follows it (J held down). */
const FOLLOW_DELAY_MS = 150;

/**
 * The project's drafts in the review queue (the same as on the annotations
 * page), docked on the left of the Mirador viewer: the viewer zooms on the
 * focused draft, the queue stays open. "List only" shows the list alone,
 * wider, and the viewer moves only on Show (O).
 */
export function DraftReviewDialog({
  open,
  onClose,
  projectId,
  viewer,
  showDrafts,
  onChanged,
  initialBatchId,
  initialUncertain = false,
  initialFilters,
}: Props) {
  const { t } = useTranslation();
  const panelWindow = usePanelWindow();
  const [drafts, setDrafts] = useState<AnnotationRow[] | null>(null);
  const [batches, setBatches] = useState<AnnotationBatch[]>([]);
  const [error, setError] = useState(false);
  const [filters, setFilters] = useState<DraftQueueFilters>(NO_FILTERS);
  const [layout, setLayout] = useReviewLayout();
  const dockRef = useRef<HTMLDivElement | null>(null);
  const shownCanvas = useRef<string | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [rows, jobs] = await Promise.all([
        listAnnotations({ projectId, status: 'draft' }),
        listBatches(projectId).catch(() => []),
      ]);
      setDrafts(rows);
      setBatches(jobs);
    } catch (e) {
      console.error(e);
      setError(true);
      setDrafts([]);
    }
  }, [projectId]);

  const initialKey = JSON.stringify(initialFilters ?? {});
  useEffect(() => {
    if (!open) return;
    setDrafts(null);
    shownCanvas.current = null;
    setFilters({
      ...NO_FILTERS,
      ...(initialBatchId !== undefined
        ? { batch: String(initialBatchId) }
        : {}),
      uncertainOnly: initialUncertain,
      ...(JSON.parse(initialKey) as Partial<DraftQueueFilters>),
    });
    load();
  }, [open, load, initialBatchId, initialUncertain, initialKey]);

  const setFilter = (patch: Partial<DraftQueueFilters>) =>
    setFilters((prev) => ({ ...prev, ...patch }));

  const canvases = useMemo(
    () => [
      ...new Set((drafts ?? []).map((d) => canvasOfPage(d.annotationPageId))),
    ],
    [drafts],
  );
  const tags = useMemo(
    () =>
      [...new Set((drafts ?? []).flatMap((d) => draftTags(d.content)))].sort(),
    [drafts],
  );
  const batchIds = [
    ...new Set([
      ...(drafts ?? []).map((d) => String(d.batchId)),
      ...(filters.batch !== ALL ? [filters.batch] : []),
    ]),
  ];

  const labelOf = useCallback(
    (id: number | null, withModel = false) => {
      const job = batches.find((b) => b.id === id);
      if (!job) return id === null ? t('reviewQueue.noBatch') : `#${id}`;
      return batchLabel(job, t, withModel ? [job.model] : []);
    },
    [batches, t],
  );

  const items = useMemo<ReviewItem[]>(
    () =>
      (drafts ?? [])
        .filter(
          (d) =>
            (filters.canvas === ALL ||
              canvasOfPage(d.annotationPageId) === filters.canvas) &&
            (filters.batch === ALL || String(d.batchId) === filters.batch) &&
            (filters.tag === ALL ||
              draftTags(d.content).includes(filters.tag)) &&
            (!filters.uncertainOnly || isUncertain(d)),
        )
        .map((d) => {
          const canvasId = canvasOfPage(d.annotationPageId);
          return {
            projectId: d.projectId ?? projectId,
            id: d.id,
            content: d.content,
            canvasId,
            fromAssistant: d.origin === 'ai',
            provenance: d,
            context: `${canvasLabel(viewer, canvasId)} · ${labelOf(d.batchId, true)}`,
          };
        }),
    [drafts, filters, viewer, labelOf, projectId],
  );

  /** The canvas picture, from the manifests loaded in Mirador. */
  const resolvePreview = useCallback(
    async (region: AnnotationRegion) => {
      if (!region.canvasId) return null;
      const manifests = viewer?.store?.getState()?.manifests ?? {};
      for (const manifest of Object.values<{ json?: unknown }>(manifests)) {
        const canvas =
          manifest?.json && findCanvas(manifest.json, region.canvasId);
        if (canvas) return getCanvasPreview(canvas);
      }
      return null;
    },
    [viewer],
  );

  /**
   * Shows the draft in the viewer, the queue staying open: drafts are
   * displayed (the project's switch may hide them), its canvas is reloaded
   * with them, then the viewer opens it, zooms on its region beside the
   * queue and selects it.
   */
  const show = useCallback(
    async (item: ReviewItem, reload = true) => {
      if (!showDrafts()) setShowDrafts(projectId, true);
      if (reload || shownCanvas.current !== item.canvasId) {
        await refreshCanvas(viewer, projectId, item.canvasId, () => true).catch(
          console.error,
        );
        shownCanvas.current = item.canvasId;
      }
      const dock = dockRef.current?.getBoundingClientRect();
      showAnnotation(
        viewer,
        { id: item.id, canvasId: item.canvasId, target: item.content?.target },
        layout === 'split' && dock ? { coveredUntilX: dock.right } : {},
      );
    },
    [viewer, projectId, showDrafts, layout],
  );

  // Beside the viewer, the viewer follows the focused draft.
  const follow = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(follow.current), []);
  const onFocusChange = (item: ReviewItem | undefined) => {
    clearTimeout(follow.current);
    if (!item || layout !== 'split') return;
    follow.current = setTimeout(() => void show(item, false), FOLLOW_DELAY_MS);
  };

  /** After an action or its undo: the canvases, the counts, the list. */
  const afterChange = async (changed: ReviewItem[]) => {
    await Promise.all(
      [...new Set(changed.map((i) => i.canvasId))].map((canvasId) =>
        refreshCanvas(viewer, projectId, canvasId, showDrafts).catch(
          console.error,
        ),
      ),
    );
    onChanged?.();
    await load();
  };

  if (!open) return null;

  const filterControls = (
    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
      <TextField
        select
        size="small"
        slotProps={showAll}
        label={t('reviewQueue.canvas')}
        value={filters.canvas}
        onChange={(e) => setFilter({ canvas: e.target.value })}
        sx={{ minWidth: 160 }}
      >
        <MenuItem value={ALL}>{t('reviewQueue.all')}</MenuItem>
        {canvases.map((id) => (
          <MenuItem key={id} value={id}>
            {canvasLabel(viewer, id)}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        size="small"
        slotProps={showAll}
        label={t('reviewQueue.batch')}
        value={filters.batch}
        onChange={(e) => setFilter({ batch: e.target.value })}
        sx={{ minWidth: 160 }}
      >
        <MenuItem value={ALL}>{t('reviewQueue.all')}</MenuItem>
        {batchIds.map((id) => (
          <MenuItem key={id} value={id}>
            {labelOf(id === 'null' ? null : Number(id))}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        size="small"
        slotProps={showAll}
        label={t('reviewQueue.tag')}
        value={filters.tag}
        onChange={(e) => setFilter({ tag: e.target.value })}
        sx={{ minWidth: 120 }}
      >
        <MenuItem value={ALL}>{t('reviewQueue.all')}</MenuItem>
        {tags.map((value) => (
          <MenuItem key={value} value={value}>
            {value}
          </MenuItem>
        ))}
      </TextField>
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={filters.uncertainOnly}
            onChange={(e) => setFilter({ uncertainOnly: e.target.checked })}
          />
        }
        label={t('reviewQueue.uncertainOnly')}
      />
    </Stack>
  );

  return (
    <Portal container={panelWindow.document.body}>
      <Box
        ref={dockRef}
        data-testid="review-dock"
        data-layout={layout}
        sx={{
          position: 'fixed',
          top: 8,
          bottom: 8,
          // Above Mirador, under dialogs (the reject reasons).
          zIndex: 1250,
          display: 'flex',
          ...(layout === 'split'
            ? { left: 8, width: 'min(560px, 45vw)' }
            : {
                left: '50%',
                transform: 'translateX(-50%)',
                width: 'min(900px, 94vw)',
              }),
        }}
      >
        <ReviewQueue
          items={items}
          title={t('reviewQueue.title', { count: drafts?.length ?? 0 })}
          loading={drafts === null}
          loadError={error}
          filters={filterControls}
          onChanged={afterChange}
          onShow={(item) => void show(item)}
          showLabel={t('reviewQueue.show')}
          onFocusChange={onFocusChange}
          onClose={onClose}
          layout={layout}
          onLayoutChange={setLayout}
          resolvePreview={resolvePreview}
          sx={{ flex: 1, width: '100%', boxShadow: 8 }}
        />
      </Box>
    </Portal>
  );
}
