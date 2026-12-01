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
import type { JobState } from '../jobs.ts';

interface AssistantJobListProps {
  jobs: JobState[];
  onDismiss: (runId: string) => void;
}

/** Progress of the project's background jobs, with stop / dismiss. */
export function AssistantJobList({ jobs, onDismiss }: AssistantJobListProps) {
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
            <Typography variant="body2" sx={{ flexGrow: 1 }} noWrap>
              {job.title}
            </Typography>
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
        </Paper>
      ))}
    </Stack>
  );
}
