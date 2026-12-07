import { useCallback, useEffect, useState } from 'react';
import { Badge, IconButton, Tooltip } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import RateReviewIcon from '@mui/icons-material/RateReview';
import { useTranslation } from 'react-i18next';
import { AssistantPanel, AssistantStatus } from './AssistantPanel.tsx';
import { JobStatusIcon } from './JobStatus.tsx';
import { useTrackedJob } from '../useTrackedJob.ts';
import { runPageAction } from '../uiBridge.ts';
import { registerDockOpener } from '../manifestFormBridge.ts';
import type { AssistantPage } from '../api.ts';
import type { ProjectReview } from '../reviewRoute.ts';
import { countAnnotations } from '../../mirador/api/annotationApi.ts';
import type { SideBarPanel } from '../../../components/elements/RightSideBar/RightSideBar.tsx';
import {
  hideSidePanel,
  showSidePanel,
  toggleSidePanel,
  useSideBarLayout,
} from '../../../components/elements/RightSideBar/sideBarStore.ts';
import { isShown } from '../../../components/elements/RightSideBar/sideBarLayout.ts';

export const ASSISTANT_PANEL = 'assistant';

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
  /** The project's review queue the address opens; null: closed. */
  review?: ProjectReview | null;
  /** Opens (filters) or closes (null) the review queue, in the address. */
  onReviewChange?: (review: ProjectReview | null) => void;
}

const EMPTY_STATUS: AssistantStatus = { draftCount: 0, jobs: [] };

/**
 * The assistant, as a panel of the right side bar (every page). Its strip
 * button (Ctrl + /) shows the drafts waiting for review and the running
 * job, also while the panel is hidden. The panel is mounted the first time
 * it is shown and then kept, on every page and in every project: one
 * conversation follows the user. Hiding it doesn't unmount it, so the
 * conversation and the jobs it follows go on.
 */
export function useAssistantSidePanel({
  projectId,
  projectTitle,
  page,
  viewer,
  language,
  userId,
  medias,
  manifests,
  review: routeReview,
  onReviewChange,
}: AssistantDockProps): SideBarPanel {
  const { t } = useTranslation();
  const layout = useSideBarLayout();
  const open = isShown(layout, ASSISTANT_PANEL);
  const [status, setStatus] = useState<AssistantStatus>(EMPTY_STATUS);
  const [panelMounted, setPanelMounted] = useState(open);
  /**
   * Bumped by the strip's review button: the panel opens its review dialog
   * on each new value, also when it mounts with one already set.
   */
  const [reviewRequest, setReviewRequest] = useState(0);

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

  // "Create / Edit with the assistant" on the Manifests page shows the panel.
  useEffect(() => registerDockOpener(() => showSidePanel(ASSISTANT_PANEL)), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === '/') {
        event.preventDefault();
        toggleSidePanel(ASSISTANT_PANEL);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The current background job, followed on every page (under the button).
  const jobStatus = useTrackedJob(status.jobs, projectId, projectTitle);
  const { markSeen } = jobStatus;
  useEffect(() => {
    if (open) markSeen();
  }, [open, markSeen]);
  const show = useCallback(() => showSidePanel(ASSISTANT_PANEL), []);
  const review = useCallback(() => {
    showSidePanel(ASSISTANT_PANEL);
    if (onReviewChange) onReviewChange({});
    else setReviewRequest((n) => n + 1);
  }, [onReviewChange]);

  // A review queue address (a link, back/forward, a job's "Review them"):
  // the panel is shown, so its queue can open.
  const reviewOpen = projectId !== undefined && Boolean(routeReview);
  useEffect(() => {
    if (reviewOpen) showSidePanel(ASSISTANT_PANEL);
  }, [reviewOpen]);

  return {
    id: ASSISTANT_PANEL,
    title: t('assistant.title'),
    icon: <AutoAwesomeIcon />,
    showLabel: t('assistant.open'),
    hideLabel: t('assistant.collapse'),
    shortcut: t('assistant.shortcut'),
    stripExtra: (
      <>
        {projectId !== undefined && status.draftCount > 0 && (
          <Tooltip
            title={t('assistant.reviewDrafts', { count: status.draftCount })}
            placement="left"
          >
            <IconButton
              aria-label={t('assistant.reviewDrafts', {
                count: status.draftCount,
              })}
              onClick={review}
            >
              <Badge badgeContent={status.draftCount} color="warning" max={999}>
                <RateReviewIcon />
              </Badge>
            </IconButton>
          </Tooltip>
        )}
        {jobStatus.showStatus && jobStatus.job && (
          <JobStatusIcon job={jobStatus.job} onOpen={show} />
        )}
      </>
    ),
    content: (
      <AssistantPanel
        projectId={projectId}
        projectTitle={projectTitle}
        page={page}
        viewer={viewer}
        language={language}
        onClose={() => hideSidePanel(ASSISTANT_PANEL)}
        onStatusChange={setStatus}
        reviewRequest={reviewRequest}
        review={routeReview}
        onReviewChange={onReviewChange}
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
    ),
  };
}
