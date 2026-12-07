import {
  Button,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { stopRun } from '../api.ts';
import { formatUsd, type JobState } from '../jobs.ts';
import { BatchOutcome } from './BatchOutcome.tsx';
import { InlineRename } from './InlineRename.tsx';

interface AssistantJobListProps {
  jobs: JobState[];
  onDismiss: (runId: string) => void;
  /** Renames a job; without it, the name can't be changed. */
  onRename?: (runId: string, title: string) => Promise<unknown>;
  /** The open project: a finished job offers to publish its drafts. */
  projectId?: number;
  /** Opens the batch's drafts for review (`uncertain`: those only). */
  onReviewBatch?: (batchId: number, uncertain: boolean) => void;
  /** Drafts of a job were published. */
  onPublished?: () => void;
}

/**
 * Progress of the project's background jobs, with stop / dismiss; once one
 * ended, its drafts: publish the sure ones, review the uncertain ones.
 */
export function AssistantJobList({
  jobs,
  onDismiss,
  onRename,
  projectId,
  onReviewBatch,
  onPublished,
}: AssistantJobListProps) {
  const { t } = useTranslation();
  if (jobs.length === 0) return null;
  return (
    <Stack spacing={1} sx={{ px: 1.5, py: 1 }} data-testid="assistant-jobs">
      {jobs.map((job) => (
        <Paper
          key={job.runId}
          variant="outlined"
          sx={{ p: 1 }}
          data-testid="assistant-job"
        >
          <Stack direction="row" sx={{ alignItems: 'center' }} spacing={1}>
            {onRename ? (
              <InlineRename
                value={job.title}
                onSave={(title) => onRename(job.runId, title)}
              >
                <Typography variant="body2" noWrap>
                  {job.title}
                </Typography>
              </InlineRename>
            ) : (
              <Typography variant="body2" sx={{ flexGrow: 1 }} noWrap>
                {job.title}
              </Typography>
            )}
            {job.finished ? (
              <IconButton
                size="small"
                aria-label={t('assistantJob.dismiss')}
                onClick={() => onDismiss(job.runId)}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            ) : (
              <Button
                size="small"
                color="error"
                onClick={() => stopRun(job.runId).catch(console.error)}
              >
                {t('assistant.stop')}
              </Button>
            )}
          </Stack>
          <LinearProgress
            variant={job.total ? 'determinate' : 'indeterminate'}
            value={job.total ? (100 * job.done) / job.total : 0}
            sx={{ my: 0.5 }}
          />
          <Typography variant="caption" color="text.secondary">
            {job.finished
              ? t(
                  job.stopReason === 'cancelled'
                    ? 'assistantJob.stoppedShort'
                    : job.stopReason === 'end_turn'
                      ? 'assistantJob.finishedShort'
                      : 'assistantJob.failedShort',
                  { count: job.drafts },
                )
              : t('assistantJob.progress', {
                  done: job.done,
                  total: job.total || '…',
                  label: job.label ?? '',
                  count: job.drafts,
                })}
          </Typography>
          {((job.costUsd ?? 0) > 0 || job.estimateUsd != null) && (
            <Typography
              variant="caption"
              color="text.secondary"
              component="div"
              data-testid="assistant-job-cost"
            >
              {job.estimateUsd != null
                ? t('assistantJob.costWithEstimate', {
                    cost: formatUsd(job.costUsd ?? 0),
                    estimate: formatUsd(job.estimateUsd),
                  })
                : t('assistantJob.cost', {
                    cost: formatUsd(job.costUsd ?? 0),
                  })}
            </Typography>
          )}
          {job.finished && job.batchId != null && projectId !== undefined && (
            <BatchOutcome
              projectId={projectId}
              batchId={job.batchId}
              onReview={(uncertain) =>
                onReviewBatch?.(job.batchId as number, uncertain)
              }
              onPublished={onPublished}
            />
          )}
        </Paper>
      ))}
    </Stack>
  );
}
