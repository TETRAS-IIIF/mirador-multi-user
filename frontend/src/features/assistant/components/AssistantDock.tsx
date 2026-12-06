import { useCallback, useEffect, useState } from 'react';
import { Badge, Box, IconButton, Stack, Tooltip } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import RateReviewIcon from '@mui/icons-material/RateReview';
import { useTranslation } from 'react-i18next';
import { AssistantPanel, AssistantStatus } from './AssistantPanel.tsx';
import { JobStatusIcon } from './JobStatus.tsx';
import { useTrackedJob } from '../useTrackedJob.ts';
import { runPageAction } from '../uiBridge.ts';
import { registerDockOpener } from '../manifestFormBridge.ts';
import type { AssistantPage } from '../api.ts';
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
  /** Its title, for the header. */
  projectTitle?: string;
  /** Outside a project: the page the user is on. */
  page: AssistantPage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  language: string;
  userId?: number;
  medias?: { id: number; title: string; mediaTypes?: string }[];
  manifests?: { id: number; title: string; thumbnailUrl?: string }[];
}

const EMPTY_STATUS: AssistantStatus = { draftCount: 0, jobs: [] };

/**
 * The assistant, docked on the right of every page. Collapsed, it is a thin
 * strip (the only way to open it, with Ctrl + /) showing the drafts waiting
 * for review and the running job. The panel is mounted the first time the
 * dock opens and then kept, on every page and in every project: one
 * conversation follows the user. Collapsing hides it without unmounting
 * it, so the conversation and the jobs it follows go on.
 */
export function AssistantDock({
  projectId,
  projectTitle,
  page,
  viewer,
  language,
  userId,
  medias,
  manifests,
}: AssistantDockProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(readOpen);
  const [panelMounted, setPanelMounted] = useState(open);
  const [status, setStatus] = useState<AssistantStatus>(EMPTY_STATUS);

  const toggle = useCallback(() => {
    setOpen((was) => {
      storeOpen(!was);
      return !was;
    });
  }, []);

  useEffect(() => {
    if (open) setPanelMounted(true);
  }, [open]);

  // Another project (or none): its own counts.
  useEffect(() => {
    setStatus(EMPTY_STATUS);
  }, [projectId]);

  // Draft badge before the panel is mounted (the panel reports it after).
  useEffect(() => {
    if (!projectId || panelMounted) return;
    let cancelled = false;
    countAnnotations({ projectId, status: 'draft' })
      .then(({ count }) => {
        if (!cancelled) setStatus((s) => ({ ...s, draftCount: count }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId, panelMounted]);

  // "Create / Edit with the assistant" on the Manifests page opens the dock.
  useEffect(
    () =>
      registerDockOpener(() => {
        storeOpen(true);
        setOpen(true);
      }),
    [],
  );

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

  // The current background job, followed on every page (under the button).
  const jobStatus = useTrackedJob(status.jobs, projectId, projectTitle);
  const { markSeen } = jobStatus;
  useEffect(() => {
    if (open) markSeen();
  }, [open, markSeen]);
  const openDock = () => {
    if (!open) toggle();
  };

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
          {jobStatus.showStatus && jobStatus.job && (
            <JobStatusIcon job={jobStatus.job} onOpen={openDock} />
          )}
        </Stack>
      )}
      {panelMounted && (
        <Box sx={{ display: open ? 'flex' : 'none', height: '100%' }}>
          <AssistantPanel
            projectId={projectId}
            projectTitle={projectTitle}
            page={page}
            viewer={viewer}
            language={language}
            onClose={toggle}
            onStatusChange={setStatus}
            userId={userId}
            medias={medias}
            manifests={manifests}
            job={jobStatus.job}
            jobProjectId={jobStatus.tracked?.projectId}
            jobProjectTitle={jobStatus.tracked?.projectTitle}
            onOpenJobProject={() => {
              const id = jobStatus.tracked?.projectId;
              if (id !== undefined)
                runPageAction('navigate', { page: 'projects', project_id: id });
            }}
            onDismissJob={jobStatus.dismiss}
          />
        </Box>
      )}
    </Box>
  );
}
