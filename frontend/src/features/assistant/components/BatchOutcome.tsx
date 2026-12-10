import { useState } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  publishDrafts,
  type PublishResult,
  useBatchSummary,
} from '../batchPublish.ts';
import { PublishConfirmDialog } from './PublishConfirmDialog.tsx';

interface BatchOutcomeProps {
  projectId: number;
  batchId: number;
  /** Opens the batch's drafts for review; `uncertain`: those only. */
  onReview: (uncertain: boolean) => void;
  /** Drafts were published (e.g. to refresh the viewer and counts). */
  onPublished?: () => void;
}

/**
 * The end of a job: "41 drafts: 38 sure, 3 uncertain", with "Publish the 38
 * sure" (after a confirmation, with the user's own client) and "Review the 3
 * uncertain". Sure: rated `high` by the assistant (see `isSure`). Publishing
 * comes with an Undo toast.
 */
export function BatchOutcome({
  projectId,
  batchId,
  onReview,
  onPublished,
}: BatchOutcomeProps) {
  const { t } = useTranslation();
  const { summary, error, reload } = useBatchSummary(projectId, batchId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PublishResult | null>(null);

  if (error) {
    return (
      <Typography variant="caption" color="error">
        {t('batchPublish.loadFailed')}
      </Typography>
    );
  }
  if (!summary) return null;

  const { drafts, sure, uncertain } = summary;
  const publish = async () => {
    setConfirming(false);
    setBusy(true);
    try {
      setResult(
        await publishDrafts(
          projectId,
          sure.map((d) => d.id),
          {
            t,
            onUndone: () => {
              setResult(null);
              reload();
              onPublished?.();
            },
          },
        ),
      );
      onPublished?.();
    } finally {
      setBusy(false);
      reload();
    }
  };

  return (
    <Stack spacing={0.5} data-testid="batch-outcome" sx={{ mt: 0.5 }}>
      <Typography variant="body2">
        {drafts.length === 0
          ? t('batchPublish.noDraftLeft')
          : t('batchPublish.counts', {
              count: drafts.length,
              sure: sure.length,
              uncertain: uncertain.length,
            })}
      </Typography>
      {result && <PublishResultLine result={result} />}
      {drafts.length > 0 && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {sure.length > 0 && (
            <Button
              size="small"
              variant="contained"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {t('batchPublish.publishSure', { count: sure.length })}
            </Button>
          )}
          <Button
            size="small"
            disabled={busy}
            onClick={() => onReview(uncertain.length > 0)}
          >
            {uncertain.length > 0
              ? t('batchPublish.reviewUncertain', { count: uncertain.length })
              : t('batchPublish.reviewAll', { count: drafts.length })}
          </Button>
        </Stack>
      )}
      <PublishConfirmDialog
        open={confirming}
        count={sure.length}
        onCancel={() => setConfirming(false)}
        onConfirm={publish}
      />
    </Stack>
  );
}

/** "38 published", and the failures if any. */
export function PublishResultLine({ result }: { result: PublishResult }) {
  const { t } = useTranslation();
  return (
    <Typography
      variant="caption"
      color={result.failed ? 'error' : 'success.main'}
      data-testid="publish-result"
    >
      {t('batchPublish.published', { count: result.published })}
      {result.failed > 0 &&
        ` · ${t('batchPublish.failed', { count: result.failed })}`}
    </Typography>
  );
}
