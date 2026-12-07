import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { type AssistantEvent, followRun, renameRun } from './api.ts';
import { applyJobEvent, type JobState, newJob } from './jobs.ts';
import { refreshCanvas, viewerContext } from './viewerBridge.ts';

/** Background jobs of the open project, followed while the panel is open. */
export function useAssistantJobs(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any,
  projectId: number | undefined,
  showDrafts: () => boolean,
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

  /** Follows a background job: progress, drafts, a notification at the end. */
  const followJob = (runId: string, title: string) => {
    if (jobFollowers.current.has(runId)) return;
    const controller = new AbortController();
    jobFollowers.current.set(runId, controller);
    jobTitles.current.set(runId, title);
    setJobs((prev) => [...prev, newJob(runId, title)]);
    const update = (event: AssistantEvent) =>
      setJobs((prev) =>
        prev.map((job) =>
          job.runId === runId ? applyJobEvent(job, event) : job,
        ),
      );
    let drafts = 0;
    followRun(
      runId,
      0,
      (event) => {
        update(event);
        if (event.type === 'draft') {
          drafts += 1;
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
          const message = t(
            event.stopReason === 'cancelled'
              ? 'assistantJob.stopped'
              : event.stopReason === 'end_turn'
                ? 'assistantJob.finished'
                : 'assistantJob.failed',
            { title: jobTitles.current.get(runId) ?? title, count: drafts },
          );
          if (event.stopReason === 'end_turn') toast.success(message);
          else toast(message);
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
