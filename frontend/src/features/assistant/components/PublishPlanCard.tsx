import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Link,
  Stack,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { AssistantEvent } from '../api.ts';
import {
  type AnnotationRow,
  listAnnotations,
} from '../../mirador/api/annotationApi.ts';
import { publishDrafts, type PublishResult } from '../batchPublish.ts';
import { canvasOfPage } from '../reviewQueue.ts';
import { setShowDrafts } from '../draftsState.ts';
import { refreshCanvas, showAnnotation } from '../viewerBridge.ts';
import { reviewBatchOnPage } from '../uiBridge.ts';
import { PublishConfirmDialog } from './PublishConfirmDialog.tsx';
import { PublishResultLine } from './BatchOutcome.tsx';

type Plan = Extract<AssistantEvent, { type: 'publish_plan' }>;

interface PublishPlanCardProps {
  plan: Plan;
  /** The open project, if any: its drafts can be shown in the viewer. */
  projectId?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer?: any;
  showDrafts: () => boolean;
  /** Drafts were published (e.g. to update the draft count). */
  onPublished?: () => void;
}

/**
 * The assistant's publish plan (`propose_publish`): its summary, the drafts
 * to publish and those to keep (with why). "Publish N" asks first, then
 * publishes with the user's own client. Only drafts still waiting are
 * offered: a plan replayed after a reload never publishes twice.
 */
export function PublishPlanCard({
  plan,
  projectId,
  viewer,
  showDrafts,
  onPublished,
}: PublishPlanCardProps) {
  const { t } = useTranslation();
  /** Drafts of the plan's project (and batch) still waiting, by id. */
  const [waiting, setWaiting] = useState<Map<string, AnnotationRow> | null>(
    null,
  );
  const [error, setError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PublishResult | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      const rows = await listAnnotations({
        projectId: plan.projectId,
        status: 'draft',
        ...(plan.batchId !== null ? { batchId: plan.batchId } : {}),
      });
      const map = new Map(rows.map((r) => [r.id, r]));
      setWaiting(map);
      return map;
    } catch (e) {
      console.error(e);
      setError(true);
      return null;
    }
  }, [plan.projectId, plan.batchId]);

  useEffect(() => {
    load();
  }, [load]);

  const toPublish = waiting
    ? plan.publish.filter((d) => waiting.has(d.id))
    : [];
  const viewable = projectId === plan.projectId && Boolean(viewer);

  const show = async (id: string) => {
    const row = waiting?.get(id);
    if (!row || projectId === undefined) return;
    const canvasId = canvasOfPage(row.annotationPageId);
    if (!showDrafts()) setShowDrafts(projectId, true);
    await refreshCanvas(viewer, projectId, canvasId, () => true).catch(
      console.error,
    );
    showAnnotation(viewer, { id, canvasId, target: row.content?.target });
  };

  const publish = async () => {
    setConfirming(false);
    setBusy(true);
    try {
      // Checked again just before: another tab may have decided some.
      const now = await load();
      if (!now) return;
      const ids = plan.publish.map((d) => d.id).filter((id) => now.has(id));
      const refreshViewer = () => {
        if (projectId !== plan.projectId || !viewer) return;
        const canvases = new Set(
          ids.map((id) => canvasOfPage(now.get(id)!.annotationPageId)),
        );
        canvases.forEach((canvasId) =>
          refreshCanvas(viewer, plan.projectId, canvasId, showDrafts).catch(
            console.error,
          ),
        );
      };
      setResult(
        await publishDrafts(plan.projectId, ids, {
          t,
          onUndone: async () => {
            setResult(null);
            onPublished?.();
            refreshViewer();
            await load();
          },
        }),
      );
      onPublished?.();
      refreshViewer();
      await load();
    } finally {
      setBusy(false);
    }
  };

  const entry = (d: { id: string; label: string }) => {
    const text = d.label || t('reviewQueue.noText');
    const still = waiting?.has(d.id) ?? true;
    return viewable && still ? (
      <Link
        component="button"
        variant="body2"
        onClick={() => show(d.id)}
        sx={{ textAlign: 'left' }}
      >
        {text}
      </Link>
    ) : (
      <Typography
        variant="body2"
        component="span"
        color={still ? 'text.primary' : 'text.secondary'}
      >
        {text}
      </Typography>
    );
  };

  return (
    <Alert
      severity="info"
      icon={false}
      data-testid="publish-plan"
      sx={{ '& .MuiAlert-message': { width: '100%' } }}
    >
      <Typography variant="subtitle2">{t('batchPublish.planTitle')}</Typography>
      {plan.summary && (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
          {plan.summary}
        </Typography>
      )}
      {plan.publish.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="caption" color="text.secondary">
            {t('batchPublish.toPublish', { count: plan.publish.length })}
          </Typography>
          <Stack component="ul" sx={{ m: 0, pl: 2 }} data-testid="plan-publish">
            {plan.publish.map((d) => (
              <li key={d.id}>{entry(d)}</li>
            ))}
          </Stack>
        </Box>
      )}
      {plan.keep.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="caption" color="text.secondary">
            {t('batchPublish.toKeep', { count: plan.keep.length })}
          </Typography>
          <Stack component="ul" sx={{ m: 0, pl: 2 }} data-testid="plan-keep">
            {plan.keep.map((d) => (
              <li key={d.id}>
                {entry(d)}
                <Typography
                  variant="caption"
                  color="text.secondary"
                  component="div"
                >
                  {d.reason}
                </Typography>
              </li>
            ))}
          </Stack>
        </Box>
      )}
      {result && <PublishResultLine result={result} />}
      {error && (
        <Typography variant="caption" color="error" component="div">
          {t('batchPublish.loadFailed')}
        </Typography>
      )}
      {waiting && !result && toPublish.length === 0 && (
        <Typography
          variant="caption"
          color="text.secondary"
          component="div"
          data-testid="plan-nothing-left"
        >
          {t('batchPublish.nothingLeft')}
        </Typography>
      )}
      <Stack
        direction="row"
        spacing={1}
        sx={{ mt: 1, justifyContent: 'flex-end', alignItems: 'center' }}
      >
        {busy && <CircularProgress size={16} />}
        <Button
          size="small"
          color="inherit"
          onClick={() => reviewBatchOnPage(plan.projectId, plan.batchId)}
        >
          {t('batchPublish.openReview')}
        </Button>
        {toPublish.length > 0 && (
          <Button
            size="small"
            variant="contained"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            {t('batchPublish.publish', { count: toPublish.length })}
          </Button>
        )}
      </Stack>
      <PublishConfirmDialog
        open={confirming}
        count={toPublish.length}
        onCancel={() => setConfirming(false)}
        onConfirm={publish}
      />
    </Alert>
  );
}
