import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Paper,
  Stack,
  type SxProps,
  type Theme,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import VerticalSplitIcon from '@mui/icons-material/VerticalSplit';
import ViewListIcon from '@mui/icons-material/ViewList';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import {
  AnnotationApiError,
  updateAnnotation,
} from '../../mirador/api/annotationApi';
import { withEditedContent } from '../../assistant/draftEdit';
import { uncertainty } from '../../assistant/uncertainty';
import { byConfidence, confidenceOf } from '../confidence';
import { useReviewKeyboard } from '../hooks/useReviewKeyboard';
import type { ReviewLayout } from '../hooks/useReviewLayout';
import {
  itemKey,
  type ReviewItem,
  useReviewQueue,
} from '../hooks/useReviewQueue';
import type { Annotation } from '../types';
import { AnnotationEditDialog } from './AnnotationEditDialog';
import { RejectDialog } from './RejectDialog';
import type { PreviewResolver } from './ReviewItemCrop';
import { ReviewQueueItem } from './ReviewQueueItem';

export interface ReviewQueueProps {
  items: ReviewItem[];
  title: string;
  /** Still loading the first list. */
  loading?: boolean;
  /** The list could not be loaded. */
  loadError?: boolean;
  /** Filters, above the list (canvas, batch, tag…). */
  filters?: ReactNode;
  /** Under the list (e.g. pages). */
  footer?: ReactNode;
  /** After an action and after its undo, with the items it changed. */
  onChanged?: (items: ReviewItem[]) => unknown;
  /** O: shows the item (in the viewer, or opens its project). */
  onShow?: (item: ReviewItem) => void;
  /** Label of the O button. */
  showLabel?: string;
  /** The focused item changed (the viewer beside the queue follows it). */
  onFocusChange?: (item: ReviewItem | undefined) => void;
  /** Esc and the close button; no close button without it. */
  onClose?: () => void;
  layout: ReviewLayout;
  onLayoutChange: (layout: ReviewLayout) => void;
  /** Beside the list in the split layout, for the focused item. */
  detail?: (item: ReviewItem) => ReactNode;
  /** Finds the canvas picture of an item, for its crop. */
  resolvePreview: PreviewResolver;
  /** The user may accept, reject and edit this item (default: yes). */
  canEdit?: (item: ReviewItem) => boolean;
  /** Keys are on (off while something else has the keyboard). */
  keyboard?: boolean;
  /** Shown when nothing is left to review (default: a short sentence). */
  emptyState?: ReactNode;
  sx?: SxProps<Theme>;
}

/**
 * What waits for the user's confirmation: a bulk accept, a reject, or
 * accepting the drafts the assistant was confident about.
 */
type Pending =
  | { kind: 'accept'; items: ReviewItem[] }
  | { kind: 'acceptConfident'; items: ReviewItem[] }
  | { kind: 'reject'; items: ReviewItem[] };

/** The annotation as the JSON editor takes it. */
const toAnnotation = (item: ReviewItem): Annotation => ({
  ...(item.content as Partial<Annotation>),
  id: item.id,
  projectId: item.projectId,
  mmu: { status: 'draft' } as Annotation['mmu'],
});

/**
 * The review queue, the same wherever drafts are reviewed (annotations page,
 * assistant): one item after the other, with its region, text and tags, and
 * big labelled buttons whose tooltips teach the keys: J / K or arrows move,
 * A accept, R reject, E edit, O show, X select, Esc close.
 */
export function ReviewQueue({
  items,
  title,
  loading = false,
  loadError = false,
  filters,
  footer,
  onChanged,
  onShow,
  showLabel,
  onFocusChange,
  onClose,
  layout,
  onLayoutChange,
  detail,
  resolvePreview,
  canEdit = () => true,
  keyboard = true,
  emptyState,
  sx,
}: ReviewQueueProps) {
  const { t } = useTranslation();
  // "Check carefully" first: low, medium, not rated, then "Looks confident".
  const ordered = useMemo(() => byConfidence(items), [items]);
  const queue = useReviewQueue(ordered, { onChanged });
  const { visible, focused, selectedVisible, allSelected } = queue;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [advanced, setAdvanced] = useState<ReviewItem | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const bulkTargets = (
    selectedVisible.length > 0 ? selectedVisible : visible
  ).filter(canEdit);
  const sureTargets = bulkTargets.filter((i) => !uncertainty(i.content));
  // Kept while the confirm dialog fades out, so its count does not flash 0.
  const confirmCount = useRef(0);
  if (pending?.kind === 'acceptConfident') {
    confirmCount.current = pending.items.length;
  }
  /** Only the drafts the assistant rated high ("Looks confident"). */
  const confidentTargets = bulkTargets.filter(
    (i) => confidenceOf(i.content) === 'high',
  );

  // Leaving the item being edited ends its edit.
  if (editingKey !== null && editingKey !== queue.focusedKey && !saving) {
    setEditingKey(null);
  }

  const focusChange = useRef(onFocusChange);
  focusChange.current = onFocusChange;
  useEffect(() => {
    focusChange.current?.(focused);
    // Only when another item gets the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue.focusedKey]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${queue.index}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [queue.index]);

  const accept = (item: ReviewItem | undefined) => {
    if (item && canEdit(item)) void queue.decide('accept', [item]);
  };
  const askReject = (item: ReviewItem | undefined) => {
    if (item && canEdit(item)) setPending({ kind: 'reject', items: [item] });
  };
  const edit = (item: ReviewItem | undefined) => {
    if (!item || !canEdit(item)) return;
    queue.focus(itemKey(item));
    setEditingKey(itemKey(item));
  };

  /** Saves the text and tags; then accepts if asked. */
  const saveEdit = async (
    item: ReviewItem,
    text: string,
    tags: string[],
    andAccept: boolean,
  ) => {
    setSaving(true);
    const version = item.version ?? item.content['mmu:version'];
    try {
      const row = await updateAnnotation(item.projectId, item.id, {
        content: withEditedContent(item.content, text, tags),
        ...(version !== undefined ? { expectedVersion: String(version) } : {}),
      });
      setEditingKey(null);
      const edited = { ...item, content: row.content };
      if (andAccept) {
        await queue.decide('accept', [edited]);
      } else {
        toast.success(t('annotations.saveSuccess'));
        await onChanged?.([edited]);
      }
    } catch (error) {
      console.error(error);
      const conflict =
        error instanceof AnnotationApiError && error.status === 409;
      toast.error(
        t(
          conflict
            ? 'annotations.errors.changedMeanwhile'
            : 'annotations.errors.saveFailed',
        ),
      );
      if (conflict) await onChanged?.([item]);
    } finally {
      setSaving(false);
    }
  };

  useReviewKeyboard(
    keyboard && editingKey === null && pending === null && advanced === null,
    {
      next: queue.next,
      previous: queue.previous,
      accept: () => accept(focused),
      reject: () => askReject(focused),
      edit: () => edit(focused),
      describe: () => edit(focused),
      open: () => focused && onShow?.(focused),
      toggleSelect: () => queue.focusedKey && queue.toggle(queue.focusedKey),
      close: () => onClose?.(),
    },
    rootRef,
  );

  const position =
    visible.length > 0
      ? t('reviewQueue.position', {
          index: queue.index + 1,
          total: visible.length,
        })
      : '';
  const showDetail = layout === 'split' && detail && focused;

  return (
    <Paper
      ref={rootRef}
      data-testid="review-queue"
      aria-label={title}
      role="region"
      sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, ...sx }}
    >
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', px: 1.5, pt: 1 }}
      >
        <Typography
          variant="h6"
          component="h2"
          sx={{ flexGrow: 1 }}
          noWrap
          id="review-queue-title"
        >
          {title}
        </Typography>
        {queue.syncing && (
          <CircularProgress size={16} aria-label={t('reviewQueue.saving')} />
        )}
        <Typography variant="caption" color="text.secondary">
          {position}
        </Typography>
        <Tooltip title={`${t('annotations.panel.previous')} (K)`}>
          <span>
            <IconButton
              aria-label={t('annotations.panel.previous')}
              onClick={queue.previous}
              disabled={queue.index <= 0}
            >
              <KeyboardArrowUpIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={`${t('annotations.panel.next')} (J)`}>
          <span>
            <IconButton
              aria-label={t('annotations.panel.next')}
              onClick={queue.next}
              disabled={queue.index >= visible.length - 1}
            >
              <KeyboardArrowDownIcon />
            </IconButton>
          </span>
        </Tooltip>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={layout}
          onChange={(_e, value) => value && onLayoutChange(value)}
          aria-label={t('reviewQueue.layout')}
        >
          <ToggleButton value="split" aria-label={t('reviewQueue.layoutSplit')}>
            <Tooltip title={t('reviewQueue.layoutSplit')}>
              <VerticalSplitIcon fontSize="small" />
            </Tooltip>
          </ToggleButton>
          <ToggleButton value="list" aria-label={t('reviewQueue.layoutList')}>
            <Tooltip title={t('reviewQueue.layoutList')}>
              <ViewListIcon fontSize="small" />
            </Tooltip>
          </ToggleButton>
        </ToggleButtonGroup>
        {onClose && (
          <Tooltip title={`${t('assistant.close')} (Esc)`}>
            <IconButton aria-label={t('assistant.close')} onClick={onClose}>
              <CloseIcon />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ px: 1.5 }}
        component="p"
      >
        {t('shortcutHelp.reviewHint')}
      </Typography>
      {filters && <Box sx={{ px: 1.5, pt: 1 }}>{filters}</Box>}
      {loadError && (
        <Alert severity="error" sx={{ mx: 1.5, mt: 1 }}>
          {t('reviewQueue.error')}
        </Alert>
      )}
      {visible.length > 0 && (
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ alignItems: 'center', flexWrap: 'wrap', px: 1.5, pt: 1 }}
        >
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={allSelected}
                indeterminate={selectedVisible.length > 0 && !allSelected}
                onChange={queue.toggleAll}
              />
            }
            label={
              selectedVisible.length > 0
                ? t('reviewQueue.selected', { count: selectedVisible.length })
                : t('reviewQueue.selectAll', { count: visible.length })
            }
          />
          <Box sx={{ flexGrow: 1 }} />
          {pending?.kind === 'accept' ? (
            <>
              <Typography variant="body2">
                {t('reviewQueue.confirmAccept', {
                  count: pending.items.length,
                })}
              </Typography>
              <Button onClick={() => setPending(null)}>
                {t('assistant.no')}
              </Button>
              <Button
                variant="contained"
                onClick={() => {
                  const targets = pending.items;
                  setPending(null);
                  void queue.decide('accept', targets);
                }}
              >
                {t('reviewQueue.confirm')}
              </Button>
            </>
          ) : (
            <>
              {/* The review views' order: Accept, then Reject. */}
              <Button
                disabled={bulkTargets.length === 0}
                onClick={() =>
                  setPending({ kind: 'accept', items: bulkTargets })
                }
              >
                {selectedVisible.length > 0
                  ? t('reviewQueue.acceptSelected', {
                      count: bulkTargets.length,
                    })
                  : t('reviewQueue.acceptAll', { count: bulkTargets.length })}
              </Button>
              {sureTargets.length > 0 &&
                sureTargets.length < bulkTargets.length && (
                  <Button
                    onClick={() =>
                      setPending({ kind: 'accept', items: sureTargets })
                    }
                    data-testid="accept-except-uncertain"
                  >
                    {t('reviewQueue.acceptExceptUncertain', {
                      count: sureTargets.length,
                    })}
                  </Button>
                )}
              {confidentTargets.length > 0 && (
                <Button
                  variant="outlined"
                  color="success"
                  onClick={() =>
                    setPending({
                      kind: 'acceptConfident',
                      items: confidentTargets,
                    })
                  }
                  data-testid="accept-confident"
                >
                  {t('reviewQueue.acceptConfident', {
                    count: confidentTargets.length,
                  })}
                </Button>
              )}
              <Button
                color="error"
                disabled={bulkTargets.length === 0}
                onClick={() =>
                  setPending({ kind: 'reject', items: bulkTargets })
                }
              >
                {selectedVisible.length > 0
                  ? t('reviewQueue.rejectSelected', {
                      count: bulkTargets.length,
                    })
                  : t('reviewQueue.rejectAll', { count: bulkTargets.length })}
              </Button>
            </>
          )}
        </Stack>
      )}
      <Box
        sx={{
          display: 'flex',
          gap: 2,
          flex: 1,
          minHeight: 0,
          p: 1.5,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
          {loading ? (
            <CircularProgress size={24} />
          ) : visible.length === 0 ? (
            (emptyState ?? (
              <Typography color="text.secondary">
                {t('reviewQueue.empty')}
              </Typography>
            ))
          ) : (
            <Stack spacing={1} ref={listRef} data-testid="review-list">
              {visible.map((item, index) => {
                const key = itemKey(item);
                return (
                  <ReviewQueueItem
                    key={key}
                    item={item}
                    index={index}
                    focused={key === queue.focusedKey}
                    selected={queue.selected.has(key)}
                    status={queue.statusOf(item)}
                    editing={key === editingKey}
                    saving={saving}
                    canEdit={canEdit(item)}
                    resolvePreview={resolvePreview}
                    showLabel={showLabel}
                    onFocus={() => queue.focus(key)}
                    onToggle={() => queue.toggle(key)}
                    onAccept={() => accept(item)}
                    onReject={() => askReject(item)}
                    onEdit={() => edit(item)}
                    onShow={
                      onShow
                        ? () => {
                            queue.focus(key);
                            onShow(item);
                          }
                        : undefined
                    }
                    onRetry={() => void queue.retry(item)}
                    onCancelEdit={() => setEditingKey(null)}
                    onSaveEdit={(text, tags, andAccept) =>
                      void saveEdit(item, text, tags, andAccept)
                    }
                    onAdvanced={() => setAdvanced(item)}
                  />
                );
              })}
            </Stack>
          )}
        </Box>
        {showDetail && (
          <Box
            data-testid="review-detail"
            sx={{
              flexShrink: 0,
              alignSelf: 'flex-start',
              maxHeight: '100%',
              overflowY: 'auto',
            }}
          >
            {detail(focused)}
          </Box>
        )}
      </Box>
      {footer && <Box sx={{ flexShrink: 0, px: 1.5, pb: 1 }}>{footer}</Box>}

      <Dialog
        open={pending?.kind === 'acceptConfident'}
        onClose={() => setPending(null)}
        aria-labelledby="accept-confident-title"
      >
        <DialogTitle id="accept-confident-title">
          {t('reviewQueue.acceptConfidentTitle')}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t('reviewQueue.acceptConfidentText', {
              count: confirmCount.current,
            })}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPending(null)}>{t('assistant.no')}</Button>
          <Button
            variant="contained"
            data-testid="accept-confident-confirm"
            onClick={() => {
              const targets = pending?.items ?? [];
              setPending(null);
              void queue.decide('accept', targets);
            }}
          >
            {t('reviewQueue.acceptConfidentConfirm', {
              count: confirmCount.current,
            })}
          </Button>
        </DialogActions>
      </Dialog>
      <RejectDialog
        open={pending?.kind === 'reject'}
        count={pending?.items.length ?? 0}
        onClose={() => setPending(null)}
        onReject={(rejection) => {
          const targets = pending?.items ?? [];
          setPending(null);
          void queue.decide('reject', targets, rejection);
        }}
      />
      <AnnotationEditDialog
        annotation={advanced ? toAnnotation(advanced) : null}
        canAccept
        onClose={() => setAdvanced(null)}
        onChanged={() => {
          if (advanced) {
            setEditingKey(null);
            void onChanged?.([advanced]);
          }
        }}
      />
    </Paper>
  );
}
