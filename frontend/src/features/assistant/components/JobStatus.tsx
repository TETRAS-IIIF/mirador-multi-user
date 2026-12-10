import {
  Box,
  Button,
  CircularProgress,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined';
import ErrorIcon from '@mui/icons-material/Error';
import { useTranslation } from 'react-i18next';
import { jobCostText, type JobState } from '../jobs.ts';
import { jobOutcome, useJobStatusText } from '../useTrackedJob.ts';
import { BatchOutcome } from './BatchOutcome.tsx';

/**
 * Under the assistant's open button: a progress ring while the job runs,
 * then a check (done), a stop sign (stopped) or an error badge (ended early).
 * Clicking it opens the assistant.
 */
export function JobStatusIcon({
  job,
  onOpen,
}: {
  job: JobState;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const statusText = useJobStatusText();
  const outcome = jobOutcome(job);
  const cost = jobCostText(job, t);
  const text = cost ? `${statusText(job)} · ${cost}` : statusText(job);
  return (
    <Tooltip title={text} placement="left">
      <IconButton
        aria-label={text}
        onClick={onOpen}
        data-testid="assistant-strip-job"
        data-outcome={outcome}
        sx={{ p: 0.5 }}
      >
        {outcome === 'running' ? (
          <Box sx={{ position: 'relative', display: 'inline-flex' }}>
            <CircularProgress
              variant={job.total ? 'determinate' : 'indeterminate'}
              value={job.total ? (100 * job.done) / job.total : undefined}
              size={34}
            />
            {job.total > 0 && (
              <Typography
                variant="caption"
                sx={{
                  position: 'absolute',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 10,
                }}
              >
                {job.done}/{job.total}
              </Typography>
            )}
          </Box>
        ) : outcome === 'finished' ? (
          <CheckCircleIcon color="success" sx={{ fontSize: 30 }} />
        ) : outcome === 'stopped' ? (
          <StopCircleOutlinedIcon color="action" sx={{ fontSize: 30 }} />
        ) : (
          <ErrorIcon color="error" sx={{ fontSize: 30 }} />
        )}
      </IconButton>
    </Tooltip>
  );
}

/**
 * The job, at the top of the conversation outside its project: how it goes
 * or ended, a way to its project (where its drafts are), and Dismiss. Once
 * ended, its drafts: publish the sure ones, review the uncertain ones.
 */
export function JobStatusCard({
  job,
  projectId,
  projectTitle,
  onOpenProject,
  onDismiss,
  onReviewBatch,
}: {
  job: JobState;
  projectId?: number;
  projectTitle?: string;
  onOpenProject: () => void;
  onDismiss: () => void;
  /** Opens the batch's drafts for review (`uncertain`: those only). */
  onReviewBatch?: (batchId: number, uncertain: boolean) => void;
}) {
  const { t } = useTranslation();
  const statusText = useJobStatusText();
  const outcome = jobOutcome(job);
  const cost = jobCostText(job, t);
  return (
    <Paper
      variant="outlined"
      data-testid="assistant-job-card"
      sx={{ m: 1, p: 1, display: 'flex', gap: 1, alignItems: 'center' }}
    >
      <Box sx={{ flex: 'none', display: 'grid' }}>
        {outcome === 'running' ? (
          <CircularProgress
            size={20}
            variant={job.total ? 'determinate' : 'indeterminate'}
            value={job.total ? (100 * job.done) / job.total : undefined}
          />
        ) : outcome === 'finished' ? (
          <CheckCircleIcon color="success" fontSize="small" />
        ) : outcome === 'stopped' ? (
          <StopCircleOutlinedIcon color="action" fontSize="small" />
        ) : (
          <ErrorIcon color="error" fontSize="small" />
        )}
      </Box>
      <Stack sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2">{statusText(job)}</Typography>
        {cost && (
          <Typography
            variant="caption"
            color="text.secondary"
            data-testid="assistant-job-card-cost"
          >
            {cost}
          </Typography>
        )}
        {projectTitle && (
          <Typography variant="caption" color="text.secondary" noWrap>
            {t('assistantJob.inProject', { project: projectTitle })}
          </Typography>
        )}
        {job.finished && job.batchId != null && projectId !== undefined && (
          <BatchOutcome
            projectId={projectId}
            batchId={job.batchId}
            onReview={(uncertain) =>
              onReviewBatch?.(job.batchId as number, uncertain)
            }
          />
        )}
      </Stack>
      <Stack sx={{ flex: 'none' }}>
        <Button size="small" onClick={onOpenProject}>
          {t('assistantJob.openProject')}
        </Button>
        {outcome !== 'running' && (
          <Button size="small" color="inherit" onClick={onDismiss}>
            {t('assistantJob.dismiss')}
          </Button>
        )}
      </Stack>
    </Paper>
  );
}
