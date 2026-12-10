import { useState } from 'react';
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
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
import { useTranslation } from 'react-i18next';
import {
  acceptRun,
  AssistantRun,
  listMyRuns,
  renameBatch,
  revertRun,
} from '../../mirador/api/annotationApi';
import { batchLabel } from '../../assistant/batchLabel';
import { InlineRename } from '../../assistant/components/InlineRename';
import { Project } from '../../projects/types/types';
import { ANNOTATIONS_QUERY_KEY } from '../hooks/useAnnotationSearch';
import { ReviewStatsTable } from './ReviewStatsTable';
import { AssistantRunsEmptyState } from '../../../components/elements/ListEmptyStates.tsx';
import { isAssistantEnabled } from '../../assistant/api';
import { openAssistantDock } from '../../assistant/manifestFormBridge';
import { ITEM_RIGHTS } from '../../../utils/mmu_types';

interface AssistantRunsViewProps {
  userProjects: Project[];
  /** Show the drafts of a run in the "To review" tab. */
  onReview: (run: AssistantRun) => void;
  /** A run was accepted or reverted: reload everything. */
  onChanged: () => unknown;
}

const STATUS_COLORS: Record<string, 'default' | 'info' | 'success' | 'error'> =
  {
    running: 'info',
    done: 'success',
    cancelled: 'default',
    reverted: 'error',
  };

/** Accepted / edited / waiting / rejected, as one bar. */
const RunBar = ({ run }: { run: AssistantRun }) => {
  const { t } = useTranslation();
  const { draft, published, editedByHuman, rejected } = run.counts;
  const accepted = Math.max(0, published - editedByHuman);
  const total = Math.max(1, accepted + editedByHuman + draft + rejected);
  const parts = [
    { key: 'accepted', n: accepted, color: 'success.main' },
    { key: 'edited', n: editedByHuman, color: 'info.main' },
    { key: 'waiting', n: draft, color: 'warning.main' },
    { key: 'rejected', n: rejected, color: 'error.main' },
  ];
  return (
    <Box>
      <Box
        sx={{
          display: 'flex',
          height: 8,
          borderRadius: 1,
          overflow: 'hidden',
          bgcolor: 'action.hover',
        }}
      >
        {parts.map(
          (p) =>
            p.n > 0 && (
              <Box
                key={p.key}
                sx={{ width: `${(p.n / total) * 100}%`, bgcolor: p.color }}
              />
            ),
        )}
      </Box>
      <Stack
        direction="row"
        spacing={2}
        sx={{ mt: 0.5, flexWrap: 'wrap' }}
        data-testid="run-counts"
      >
        {parts.map((p) => (
          <Typography key={p.key} variant="caption" color="text.secondary">
            <Box
              component="span"
              sx={{
                display: 'inline-block',
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: p.color,
                mr: 0.5,
              }}
            />
            {t(`annotations.runs.${p.key}`, { count: p.n })}
          </Typography>
        ))}
      </Stack>
    </Box>
  );
};

type Confirm =
  | { kind: 'accept'; run: AssistantRun }
  | {
      kind: 'revert';
      run: AssistantRun;
      wouldDelete: number;
      keptHumanEdited: number;
    };

/** The assistant's runs, what became of their drafts, and run-wide actions. */
export const AssistantRunsView = ({
  userProjects,
  onReview,
  onChanged,
}: AssistantRunsViewProps) => {
  const { t } = useTranslation();
  const runs = useQuery({
    queryKey: [...ANNOTATIONS_QUERY_KEY, 'runs'],
    queryFn: listMyRuns,
  });
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);

  const projectTitle = (id: number) =>
    userProjects.find((p) => p.id === id)?.title ?? `#${id}`;

  /** Renames a run; the filters' list of runs shows the new name too. */
  const rename = async (run: AssistantRun, title: string) => {
    await renameBatch(run.id, title);
    await Promise.all(
      ['runs', 'facets'].map((key) =>
        queryClient.invalidateQueries({
          queryKey: [...ANNOTATIONS_QUERY_KEY, key],
        }),
      ),
    );
  };

  const askRevert = async (run: AssistantRun) => {
    setBusy(true);
    try {
      const counts = await revertRun(run.id, { dryRun: true });
      setForce(false);
      setConfirm({
        kind: 'revert',
        run,
        wouldDelete: counts.wouldDelete ?? 0,
        keptHumanEdited: counts.keptHumanEdited,
      });
    } catch (e) {
      console.error(e);
      toastError(t, {
        what: t('annotations.runs.failed'),
        error: e,
        retry: () => askRevert(run),
      });
    } finally {
      setBusy(false);
    }
  };

  const confirmAction = async () => {
    if (!confirm) return;
    const { run } = confirm;
    setBusy(true);
    try {
      if (confirm.kind === 'accept') {
        const { accepted } = await acceptRun(run.id);
        toast.success(t('annotations.review.accepted', { count: accepted }));
      } else {
        const { deleted } = await revertRun(run.id, { force });
        toast.success(t('annotations.runs.reverted', { count: deleted }));
      }
      setConfirm(null);
      await onChanged();
    } catch (e) {
      // The confirm dialog stays open: its button repeats the action.
      console.error(e);
      toastError(t, { what: t('annotations.runs.failed'), error: e });
    } finally {
      setBusy(false);
    }
  };

  if (runs.isPending) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (runs.isError) {
    return <Alert severity="error">{t('annotations.runs.loadFailed')}</Alert>;
  }
  if (runs.data.length === 0) {
    // Asking the assistant to annotate needs a project the user may edit.
    const canAsk =
      isAssistantEnabled() &&
      userProjects.some(
        (p) =>
          p.rights === ITEM_RIGHTS.ADMIN || p.rights === ITEM_RIGHTS.EDITOR,
      );
    return (
      <AssistantRunsEmptyState
        onAskAssistant={canAsk ? openAssistantDock : undefined}
      />
    );
  }

  return (
    <Stack spacing={1.5}>
      <ReviewStatsTable />
      {runs.data.map((run) => {
        const reverted = run.status === 'reverted';
        return (
          <Paper key={run.id} sx={{ p: 1.5 }} data-testid="assistant-run">
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flexWrap: 'wrap',
              }}
            >
              <Box sx={{ width: '100%', minWidth: 0 }}>
                <InlineRename
                  value={run.title ?? ''}
                  allowEmpty
                  onSave={(title) => rename(run, title)}
                >
                  <Typography variant="subtitle1" noWrap>
                    {batchLabel(run, t)}
                  </Typography>
                </InlineRename>
              </Box>
              <Chip
                size="small"
                label={t(`annotations.runs.status.${run.status}`, {
                  defaultValue: run.status,
                })}
                color={STATUS_COLORS[run.status] ?? 'default'}
              />
              <Typography variant="body2" color="text.secondary">
                {[
                  projectTitle(run.projectId),
                  run.model,
                  t('annotations.runs.proposed', { count: run.proposedCount }),
                ].join(' · ')}
              </Typography>
            </Box>
            {run.instructions && (
              <Tooltip
                title={
                  <Box sx={{ whiteSpace: 'pre-wrap' }}>{run.instructions}</Box>
                }
              >
                <Typography
                  variant="body2"
                  color="text.secondary"
                  noWrap
                  sx={{ my: 0.5 }}
                >
                  {run.instructions}
                </Typography>
              </Tooltip>
            )}
            <Box sx={{ my: 1 }}>
              <RunBar run={run} />
            </Box>
            {!reverted && (
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant="contained"
                  disabled={run.counts.draft === 0}
                  onClick={() => onReview(run)}
                >
                  {t('annotations.runs.review', { count: run.counts.draft })}
                </Button>
                <Button
                  size="small"
                  color="success"
                  disabled={busy || run.counts.draft === 0}
                  onClick={() => setConfirm({ kind: 'accept', run })}
                >
                  {t('annotations.runs.acceptRest', {
                    count: run.counts.draft,
                  })}
                </Button>
                <Button
                  size="small"
                  color="error"
                  disabled={busy}
                  onClick={() => askRevert(run)}
                >
                  {t('annotations.runs.revert')}
                </Button>
              </Stack>
            )}
          </Paper>
        );
      })}

      <Dialog open={confirm !== null} onClose={() => setConfirm(null)}>
        {confirm?.kind === 'accept' && (
          <>
            <DialogTitle>
              {t('annotations.runs.acceptConfirmTitle', {
                count: confirm.run.counts.draft,
              })}
            </DialogTitle>
            <DialogContent>
              {t('annotations.runs.acceptConfirmText')}
            </DialogContent>
          </>
        )}
        {confirm?.kind === 'revert' && (
          <>
            <DialogTitle>
              {t('annotations.runs.revertConfirmTitle', { id: confirm.run.id })}
            </DialogTitle>
            <DialogContent>
              <Typography gutterBottom>
                {t('annotations.runs.revertConfirmText', {
                  count:
                    confirm.wouldDelete + (force ? confirm.keptHumanEdited : 0),
                })}
              </Typography>
              {confirm.keptHumanEdited > 0 && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={force}
                      onChange={(e) => setForce(e.target.checked)}
                    />
                  }
                  label={t('annotations.runs.revertForce', {
                    count: confirm.keptHumanEdited,
                  })}
                />
              )}
            </DialogContent>
          </>
        )}
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>
            {t('annotations.cancel')}
          </Button>
          <Button
            variant="contained"
            color={confirm?.kind === 'revert' ? 'error' : 'success'}
            disabled={busy}
            onClick={confirmAction}
          >
            {t(
              confirm?.kind === 'revert'
                ? 'annotations.runs.revert'
                : 'annotations.review.accept',
            )}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};
