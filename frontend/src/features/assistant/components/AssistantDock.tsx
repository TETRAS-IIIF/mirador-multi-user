import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Box,
  CircularProgress,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import RateReviewIcon from '@mui/icons-material/RateReview';
import { useTranslation } from 'react-i18next';
import { AssistantPanel, AssistantStatus } from './AssistantPanel.tsx';
import { countAnnotations } from '../../mirador/api/annotationApi.ts';

const STORAGE_KEY = 'mmu.assistant.dockOpen';
export const DOCK_STRIP_WIDTH = 52;
export const DOCK_PANEL_WIDTH = 380;

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function storeOpen(open: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(open));
  } catch {
    // Private mode or blocked storage: the dock still works, unremembered.
  }
}

interface AssistantDockProps {
  /** The open project, if any: the panel works on it. */
  projectId?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  language: string;
  userId?: number;
  medias?: { id: number; title: string; mediaTypes?: string }[];
}

const EMPTY_STATUS: AssistantStatus = { draftCount: 0, jobs: [] };

/**
 * The assistant, docked on the right of every page. Collapsed, it is a thin
 * strip (the only way to open it, with Ctrl + /) showing the drafts waiting
 * for review and the running job. Collapsing hides the panel without
 * unmounting it, so the conversation and the jobs it follows go on.
 */
export function AssistantDock({
  projectId,
  viewer,
  language,
  userId,
  medias,
}: AssistantDockProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(readOpen);
  // The project panel is mounted the first time the dock opens in a project.
  const [mountedFor, setMountedFor] = useState<number | undefined>(
    open ? projectId : undefined,
  );
  const [status, setStatus] = useState<AssistantStatus>(EMPTY_STATUS);

  const toggle = useCallback(() => {
    setOpen((was) => {
      storeOpen(!was);
      return !was;
    });
  }, []);

  useEffect(() => {
    if (open && projectId) setMountedFor(projectId);
  }, [open, projectId]);

  // Another project (or none): its own counts.
  useEffect(() => {
    setStatus(EMPTY_STATUS);
  }, [projectId]);

  // Draft badge before the panel is mounted (the panel reports it after).
  useEffect(() => {
    if (!projectId || mountedFor === projectId) return;
    let cancelled = false;
    countAnnotations({ projectId, status: 'draft' })
      .then(({ count }) => {
        if (!cancelled) setStatus((s) => ({ ...s, draftCount: count }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId, mountedFor]);

  // Elements fixed to the right edge of the window (the project's media and
  // manifest drawers) read this to stay clear of the dock.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      '--mmu-dock-width',
      `${open ? DOCK_PANEL_WIDTH : DOCK_STRIP_WIDTH}px`,
    );
    return () => {
      root.style.removeProperty('--mmu-dock-width');
    };
  }, [open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === '/') {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  const runningJob = status.jobs.find((job) => !job.finished);
  const panelMounted = projectId !== undefined && mountedFor === projectId;

  return (
    <Box
      data-testid="assistant-dock"
      sx={{
        display: 'flex',
        flexShrink: 0,
        height: '100vh',
        // Narrow screens: the open dock covers the page instead of shrinking it.
        position: { xs: open ? 'fixed' : 'static', md: 'static' },
        right: 0,
        top: 0,
        zIndex: (theme) => theme.zIndex.drawer + 1,
        bgcolor: 'background.paper',
        borderLeft: 1,
        borderColor: 'divider',
      }}
    >
      {!open && (
        <Stack
          data-testid="assistant-strip"
          spacing={1.5}
          sx={{ width: DOCK_STRIP_WIDTH, pt: 1.5, alignItems: 'center' }}
        >
          <Tooltip
            title={`${t('assistant.open')} (${t('assistant.shortcut')})`}
            placement="left"
          >
            <IconButton
              color="primary"
              aria-label={t('assistant.open')}
              onClick={toggle}
            >
              <AutoAwesomeIcon />
            </IconButton>
          </Tooltip>
          {projectId !== undefined && status.draftCount > 0 && (
            <Tooltip
              title={t('assistant.reviewDrafts', { count: status.draftCount })}
              placement="left"
            >
              <IconButton
                aria-label={t('assistant.reviewDrafts', {
                  count: status.draftCount,
                })}
                onClick={toggle}
              >
                <Badge
                  badgeContent={status.draftCount}
                  color="warning"
                  max={999}
                >
                  <RateReviewIcon />
                </Badge>
              </IconButton>
            </Tooltip>
          )}
          {runningJob && (
            <Tooltip
              title={t('assistant.jobProgress', {
                title: runningJob.title,
                done: runningJob.done,
                total: runningJob.total || '?',
              })}
              placement="left"
            >
              <Box
                data-testid="assistant-strip-job"
                sx={{ position: 'relative', display: 'inline-flex' }}
              >
                <CircularProgress
                  variant={runningJob.total ? 'determinate' : 'indeterminate'}
                  value={
                    runningJob.total
                      ? (100 * runningJob.done) / runningJob.total
                      : undefined
                  }
                  size={34}
                />
                {runningJob.total > 0 && (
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
                    {runningJob.done}/{runningJob.total}
                  </Typography>
                )}
              </Box>
            </Tooltip>
          )}
        </Stack>
      )}
      {panelMounted && (
        <Box sx={{ display: open ? 'flex' : 'none', height: '100%' }}>
          <AssistantPanel
            key={projectId}
            projectId={projectId}
            viewer={viewer}
            language={language}
            onClose={toggle}
            onStatusChange={setStatus}
            userId={userId}
            medias={medias}
          />
        </Box>
      )}
      {open && projectId === undefined && (
        <Paper
          square
          elevation={0}
          data-testid="assistant-dock-no-project"
          sx={{
            width: DOCK_PANEL_WIDTH,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <Stack
            direction="row"
            spacing={1}
            sx={{
              px: 1.5,
              height: 56,
              borderBottom: 1,
              borderColor: 'divider',
              alignItems: 'center',
            }}
          >
            <AutoAwesomeIcon color="primary" />
            <Typography variant="subtitle1" sx={{ flex: 1 }}>
              {t('assistant.title')}
            </Typography>
            <Tooltip
              title={`${t('assistant.collapse')} (${t('assistant.shortcut')})`}
            >
              <IconButton aria-label={t('assistant.collapse')} onClick={toggle}>
                <KeyboardDoubleArrowRightIcon />
              </IconButton>
            </Tooltip>
          </Stack>
          <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
            {t('assistant.dockNoProject')}
          </Typography>
        </Paper>
      )}
    </Box>
  );
}
