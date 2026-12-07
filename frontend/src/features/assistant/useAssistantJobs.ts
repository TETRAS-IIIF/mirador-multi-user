import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type AssistantEvent, followRun, renameRun } from './api.ts';
import { applyJobEvent, formatUsd, type JobState, newJob } from './jobs.ts';
import { showJobDoneToast } from './components/JobDoneToast.tsx';
import { refreshCanvas, viewerContext } from './viewerBridge.ts';

/** Background jobs of the open project, followed while the panel is open. */
export function useAssistantJobs(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any,
  projectId: number | undefined,
  showDrafts: () => boolean,
  /** Opens a batch's drafts for review (the end toast's "Review them"). */
  onReviewBatch?: (batchId: number) => void,
) {
  const { t } = useTranslation();
  const [jobs, setJobs] = useState<JobState[]>([]);
  const jobFollowers = useRef(new Map<string, AbortController>());
  /** Current name of each job (renamed while it runs), for the end toast. */
  const jobTitles = useRef(new Map<string, string>());

  // Stop following when the panel closes or the project changes.
  useEffect(() => {
    const followers = jobFollowers.current;
    return () => {
      followers.forEach((controller) => controller.abort());
      followers.clear();
      // Another project (or none): its own jobs.
      setJobs([]);
    };
  }, [projectId]);

  /**
   * Follows a background job: progress, drafts, cost, a notification at the
   * end. `estimateUsd`: what the job dialog estimated, if started here.
   */
  const followJob = (
    runId: string,
    title: string,
    estimateUsd: number | null = null,
  ) => {
    if (jobFollowers.current.has(runId)) return;
    const controller = new AbortController();
    jobFollowers.current.set(runId, controller);
    jobTitles.current.set(runId, title);
    setJobs((prev) => [...prev, newJob(runId, title, estimateUsd)]);
    const update = (event: AssistantEvent) =>
      setJobs((prev) =>
        prev.map((job) =>
          job.runId === runId ? applyJobEvent(job, event) : job,
        ),
      );
    let drafts = 0;
    let costUsd = 0;
    let batchId: number | null = null;
    followRun(
      runId,
      0,
      (event) => {
        update(event);
        if (event.type === 'usage') costUsd = event.costUsd;
        if (event.type === 'draft') {
          drafts += 1;
          batchId = batchId ?? event.batchId;
          // Show the job's drafts on the open canvas as they come.
          if (
            projectId !== undefined &&
            viewerContext(viewer).canvasId === event.canvasId
          ) {
            refreshCanvas(viewer, projectId, event.canvasId, showDrafts).catch(
              console.error,
            );
          }
        }
        if (event.type === 'done') {
          const outcome = t(
            event.stopReason === 'cancelled'
              ? 'assistantJob.stopped'
              : event.stopReason === 'end_turn'
                ? 'assistantJob.finished'
                : 'assistantJob.failed',
            { title: jobTitles.current.get(runId) ?? title, count: drafts },
          );
          const reviewBatch = batchId;
          showJobDoneToast({
            message:
              costUsd > 0
                ? t('assistantJob.withCost', {
                    message: outcome,
                    cost: formatUsd(costUsd),
                  })
                : outcome,
            success: event.stopReason === 'end_turn',
            reviewLabel: t('assistantJob.reviewThem'),
            onReview:
              drafts > 0 && reviewBatch !== null && onReviewBatch
                ? () => onReviewBatch(reviewBatch)
                : undefined,
          });
        }
      },
      controller.signal,
    )
      .catch((error) => {
        if (!controller.signal.aborted) console.error(error);
      })
      .finally(() => jobFollowers.current.delete(runId));
  };

  const dismissJob = (runId: string) =>
    setJobs((prev) => prev.filter((j) => j.runId !== runId));

  /**
   * Renames a job (and its batch, through the agents backend). Only this
   * state holds the name: progress events never carry it.
   */
  const renameJob = async (runId: string, title: string) => {
    const result = await renameRun(runId, title);
    const name = result?.title || title;
    jobTitles.current.set(runId, name);
    setJobs((prev) =>
      prev.map((job) => (job.runId === runId ? { ...job, title: name } : job)),
    );
  };

  return { jobs, followJob, dismissJob, renameJob };
}
