import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  type AnnotationBatch,
  type AnnotationRow,
  listAnnotations,
  listBatches,
} from '../../mirador/api/annotationApi.ts';
import { reviewWithUndo } from '../../annotations/reviewUndo.tsx';
import { draftTags, draftText } from '../draftContent.ts';
import { refreshCanvas, showAnnotation } from '../viewerBridge.ts';
import { setShowDrafts } from '../draftsState.ts';
import { canvasLabel, canvasOfPage } from '../reviewQueue.ts';
import { isUncertain } from '../batchPublish.ts';
import { batchLabel } from '../batchLabel.ts';
import { provenanceLabel } from '../../annotations/provenance.ts';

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
};

const ALL = '';
/** Selects show "All" (the empty value) instead of an empty box. */
const showAll = {
  inputLabel: { shrink: true },
  select: { displayEmpty: true },
};

/**
 * Every draft of the project in one list, with filters (canvas, batch, tag),
 * Accept / Reject / Show, a checkbox per draft for bulk actions on the
 * selection (on the whole filtered list when nothing is selected), and
 * keyboard shortcuts: J / K to move, X to select, A to accept, R to reject,
 * S to show.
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
}: Props) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState<AnnotationRow[] | null>(null);
  const [batches, setBatches] = useState<AnnotationBatch[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [canvas, setCanvas] = useState(ALL);
  const [batch, setBatch] = useState(ALL);
  const [tag, setTag] = useState(ALL);
  const [uncertainOnly, setUncertainOnly] = useState(false);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<
    'accept' | 'acceptSure' | 'reject' | null
  >(null);
  const listRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!open) return;
    setDrafts(null);
    setConfirming(null);
    setSelected(new Set());
    setBatch(initialBatchId !== undefined ? String(initialBatchId) : ALL);
    setUncertainOnly(initialUncertain);
    load();
  }, [open, load, initialBatchId, initialUncertain]);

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
  const visible = useMemo(
    () =>
      (drafts ?? []).filter(
        (d) =>
          (canvas === ALL || canvasOfPage(d.annotationPageId) === canvas) &&
          (batch === ALL || String(d.batchId) === batch) &&
          (tag === ALL || draftTags(d.content).includes(tag)) &&
          (!uncertainOnly || isUncertain(d)),
      ),
    [drafts, canvas, batch, tag, uncertainOnly],
  );

  /** Selected drafts still in the filtered list: hidden ones are left alone. */
  const selectedVisible = useMemo(
    () => visible.filter((d) => selected.has(d.id)),
    [visible, selected],
  );
  /** Bulk actions apply to the selection, or to the whole filtered list. */
  const bulkTargets = selectedVisible.length > 0 ? selectedVisible : visible;
  const allSelected =
    visible.length > 0 && selectedVisible.length === visible.length;
  /** "Accept all except uncertain": the bulk targets the assistant was sure of. */
  const sureTargets = bulkTargets.filter((d) => !isUncertain(d));
  const batchIds = [
    ...new Set([
      ...(drafts ?? []).map((d) => String(d.batchId)),
      ...(batch !== ALL ? [batch] : []),
    ]),
  ];

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const d of visible) {
        if (allSelected) next.delete(d.id);
        else next.add(d.id);
      }
      return next;
    });

  useEffect(() => {
    if (current >= visible.length) setCurrent(Math.max(0, visible.length - 1));
  }, [visible.length, current]);

  /** Reloads the given canvases in Mirador, then the list. */
  const afterChange = async (pageIds: string[]) => {
    await Promise.all(
      [...new Set(pageIds)].map((pageId) =>
        refreshCanvas(
          viewer,
          projectId,
          canvasOfPage(pageId),
          showDrafts,
        ).catch(console.error),
      ),
    );
    onChanged?.();
  };

  /**
   * Accepts or rejects drafts in one request; a toast offers to undo for 10
   * seconds. After the action and after an undo, the canvases and the list
   * are reloaded.
   */
  const act = async (targets: AnnotationRow[], accept: boolean) => {
    if (targets.length === 0) return;
    setBusy(true);
    const pageIds = targets.map((d) => d.annotationPageId);
    let firstCall = true;
    try {
      const outcome = await reviewWithUndo(
        accept ? 'accept' : 'reject',
        targets.map((d) => ({ projectId, id: d.id })),
        {
          t,
          onChanged: async (result) => {
            if (firstCall) {
              // The action itself: drop what was decided from the list.
              firstCall = false;
              const done = new Set(result.done.map((r) => r.id));
              setDrafts((prev) => (prev ?? []).filter((d) => !done.has(d.id)));
              await afterChange(pageIds);
            } else {
              // An undo: the drafts come back.
              await afterChange(pageIds);
              await load();
            }
          },
        },
      );
      setError(outcome.failed.length > 0);
      if (outcome.failed.length) await load();
    } catch (e) {
      console.error(e);
      setError(true);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const decide = (draft: AnnotationRow, accept: boolean) =>
    act([draft], accept);

  /** Accepts or rejects the selection, or the whole filtered list. */
  const decideAll = async (accept: boolean, exceptUncertain = false) => {
    setConfirming(null);
    const targets = exceptUncertain ? sureTargets : bulkTargets;
    setSelected(new Set());
    await act(targets, accept);
  };

  /**
   * Shows the draft in the viewer: drafts are displayed (the project's switch
   * may hide them), its canvas is reloaded with them, then the viewer opens
   * it, zooms on its region and selects it.
   */
  const show = async (draft: AnnotationRow) => {
    const canvasId = canvasOfPage(draft.annotationPageId);
    onClose();
    if (!showDrafts()) setShowDrafts(projectId, true);
    await refreshCanvas(viewer, projectId, canvasId, () => true).catch(
      console.error,
    );
    showAnnotation(viewer, {
      id: draft.id,
      canvasId,
      target: draft.content?.target,
    });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (busy || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (target.getAttribute('role') === 'combobox') return;
    const draft = visible[current];
    const key = event.key.toLowerCase();
    if (key === 'j' || event.key === 'ArrowDown') {
      setCurrent((i) => Math.min(i + 1, visible.length - 1));
    } else if (key === 'k' || event.key === 'ArrowUp') {
      setCurrent((i) => Math.max(i - 1, 0));
    } else if (key === 'x' && draft) {
      toggle(draft.id);
    } else if (key === 'a' && draft) {
      decide(draft, true);
    } else if (key === 'r' && draft) {
      decide(draft, false);
    } else if (key === 's' && draft) {
      show(draft);
    } else {
      return;
    }
    event.preventDefault();
  };

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${current}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const labelOf = (id: number | null, withModel = false) => {
    const job = batches.find((b) => b.id === id);
    if (!job) return id === null ? t('reviewQueue.noBatch') : `#${id}`;
    return batchLabel(job, t, withModel ? [job.model] : []);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="md"
      onKeyDown={onKeyDown}
      aria-labelledby="draft-review-title"
    >
      <DialogTitle id="draft-review-title">
        {t('reviewQueue.title', { count: drafts?.length ?? 0 })}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ flexWrap: 'wrap' }}
            useFlexGap
          >
            <TextField
              select
              size="small"
              slotProps={showAll}
              label={t('reviewQueue.canvas')}
              value={canvas}
              onChange={(e) => setCanvas(e.target.value)}
              sx={{ minWidth: 200 }}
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
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              sx={{ minWidth: 200 }}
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
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              sx={{ minWidth: 160 }}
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
                  checked={uncertainOnly}
                  onChange={(e) => setUncertainOnly(e.target.checked)}
                />
              }
              label={t('reviewQueue.uncertainOnly')}
            />
          </Stack>
          {error && <Alert severity="error">{t('reviewQueue.error')}</Alert>}
          <Typography variant="caption" color="text.secondary">
            {t('reviewQueue.shortcuts')}
          </Typography>
          {visible.length > 0 && (
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={allSelected}
                  indeterminate={selectedVisible.length > 0 && !allSelected}
                  onChange={toggleAll}
                />
              }
              label={
                selectedVisible.length > 0
                  ? t('reviewQueue.selected', {
                      count: selectedVisible.length,
                    })
                  : t('reviewQueue.selectAll', { count: visible.length })
              }
            />
          )}
          {drafts === null ? (
            <CircularProgress size={24} />
          ) : visible.length === 0 ? (
            <Typography color="text.secondary">
              {t('reviewQueue.empty')}
            </Typography>
          ) : (
            <Stack spacing={1} ref={listRef} data-testid="review-list">
              {visible.map((draft, index) => (
                <Box
                  key={draft.id}
                  data-index={index}
                  data-testid="review-item"
                  aria-current={index === current}
                  aria-selected={selected.has(draft.id)}
                  onClick={() => setCurrent(index)}
                  sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 1,
                    border: 1,
                    borderColor: index === current ? 'primary.main' : 'divider',
                    borderRadius: 1,
                    p: 1,
                    outline: index === current ? '1px solid' : 'none',
                    outlineColor: 'primary.main',
                    bgcolor: selected.has(draft.id)
                      ? 'action.selected'
                      : 'transparent',
                  }}
                >
                  <Checkbox
                    size="small"
                    checked={selected.has(draft.id)}
                    onChange={() => toggle(draft.id)}
                    onClick={(e) => e.stopPropagation()}
                    slotProps={{
                      input: { 'aria-label': t('reviewQueue.select') },
                    }}
                    sx={{ p: 0.5 }}
                  />
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="body2">
                      {draftText(draft.content) || t('reviewQueue.noText')}
                    </Typography>
                    {draft.origin === 'ai' && (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        component="p"
                        data-testid="review-provenance"
                      >
                        {provenanceLabel(draft, draft.content, t)}
                      </Typography>
                    )}
                    <Stack
                      direction="row"
                      spacing={0.5}
                      useFlexGap
                      sx={{ alignItems: 'center', flexWrap: 'wrap', mt: 0.5 }}
                    >
                      {isUncertain(draft) && (
                        <Chip
                          size="small"
                          color="warning"
                          variant="outlined"
                          label={t('assistant.uncertain')}
                          data-testid="review-uncertain"
                        />
                      )}
                      {draftTags(draft.content).map((value) => (
                        <Chip key={value} size="small" label={value} />
                      ))}
                      <Typography variant="caption" color="text.secondary">
                        {canvasLabel(
                          viewer,
                          canvasOfPage(draft.annotationPageId),
                        )}
                        {' · '}
                        {labelOf(draft.batchId, true)}
                      </Typography>
                      <Box sx={{ flexGrow: 1 }} />
                      <Button size="small" onClick={() => show(draft)}>
                        {t('reviewQueue.show')}
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        disabled={busy}
                        onClick={() => decide(draft, false)}
                      >
                        {t('assistant.reject')}
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        disabled={busy}
                        onClick={() => decide(draft, true)}
                      >
                        {t('assistant.accept')}
                      </Button>
                    </Stack>
                  </Box>
                </Box>
              ))}
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {confirming ? (
          <>
            <Typography variant="body2" sx={{ mr: 1 }}>
              {t(
                confirming === 'reject'
                  ? 'reviewQueue.confirmReject'
                  : 'reviewQueue.confirmAccept',
                {
                  count:
                    confirming === 'acceptSure'
                      ? sureTargets.length
                      : bulkTargets.length,
                },
              )}
            </Typography>
            <Button onClick={() => setConfirming(null)}>
              {t('assistant.no')}
            </Button>
            <Button
              variant="contained"
              color={confirming === 'reject' ? 'error' : 'primary'}
              onClick={() =>
                decideAll(confirming !== 'reject', confirming === 'acceptSure')
              }
            >
              {t('reviewQueue.confirm')}
            </Button>
          </>
        ) : (
          <>
            <Button
              color="error"
              disabled={busy || visible.length === 0}
              onClick={() => setConfirming('reject')}
            >
              {selectedVisible.length > 0
                ? t('reviewQueue.rejectSelected', {
                    count: selectedVisible.length,
                  })
                : t('reviewQueue.rejectAll', { count: visible.length })}
            </Button>
            <Button
              disabled={busy || visible.length === 0}
              onClick={() => setConfirming('accept')}
            >
              {selectedVisible.length > 0
                ? t('reviewQueue.acceptSelected', {
                    count: selectedVisible.length,
                  })
                : t('reviewQueue.acceptAll', { count: visible.length })}
            </Button>
            {sureTargets.length > 0 &&
              sureTargets.length < bulkTargets.length && (
                <Button
                  disabled={busy}
                  onClick={() => setConfirming('acceptSure')}
                  data-testid="accept-except-uncertain"
                >
                  {t('reviewQueue.acceptExceptUncertain', {
                    count: sureTargets.length,
                  })}
                </Button>
              )}
            <Box sx={{ flexGrow: 1 }} />
            <Button onClick={onClose}>{t('assistant.close')}</Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
