import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { followRun } from './api.ts';
import { applyJobEvent, newJob, type JobState } from './jobs.ts';

/**
 * The current background job, shown under the assistant's open button on
 * every page (root_repo_claude#30, #31): the last job the user started or
 * found running in a project. Kept in the browser, so it survives page
 * changes and reloads; followed from its events, apart from the project's
 * panel.
 */
export type TrackedJob = {
  runId: string;
  title: string;
  projectId: number;
  projectTitle?: string;
  /** The user opened the assistant after it ended: no more icon. */
  seen?: boolean;
};

const STORAGE_KEY = 'mmu.assistant.job';

function readTracked(): TrackedJob | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const value = raw ? JSON.parse(raw) : null;
    return value && typeof value.runId === 'string' ? value : null;
  } catch {
    return null;
  }
}

function writeTracked(value: TrackedJob | null) {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode: tracked for this page only.
  }
}

/** How a job ended, or that it runs. */
export type JobOutcome = 'running' | 'finished' | 'stopped' | 'failed';

export function jobOutcome(job: JobState): JobOutcome {
  if (!job.finished) return 'running';
  if (job.stopReason === 'end_turn') return 'finished';
  if (job.stopReason === 'cancelled') return 'stopped';
  return 'failed';
}

/**
 * @param panelJobs jobs reported by the open project's panel
 * @param projectId the open project, if any
 */
export function useTrackedJob(
  panelJobs: JobState[],
  projectId?: number,
  projectTitle?: string,
) {
  const [tracked, setTracked] = useState<TrackedJob | null>(readTracked);
  const [job, setJob] = useState<JobState | null>(null);

  const track = useCallback((value: TrackedJob | null) => {
    writeTracked(value);
    setTracked(value);
  }, []);

  // A job started (or found running) in the open project becomes the one.
  useEffect(() => {
    if (projectId === undefined) return;
    const running = [...panelJobs].reverse().find((j) => !j.finished);
    if (running && running.runId !== tracked?.runId) {
      track({
        runId: running.runId,
        title: running.title,
        projectId,
        projectTitle,
      });
    }
  }, [panelJobs, projectId, projectTitle, tracked?.runId, track]);

  // Follow it: its events replay from the start, then come live.
  const runId = tracked?.runId;
  const title = tracked?.title ?? '';
  useEffect(() => {
    if (!runId) {
      setJob(null);
      return;
    }
    const controller = new AbortController();
    setJob(newJob(runId, title));
    followRun(
      runId,
      0,
      (event) =>
        setJob((current) =>
          applyJobEvent(current ?? newJob(runId, title), event),
        ),
      controller.signal,
    ).catch(() => {
      // Gone (the assistant restarted, or it ended long ago): forget it.
      if (!controller.signal.aborted) {
        setJob(null);
        track(null);
      }
    });
    return () => controller.abort();
  }, [runId, title, track]);

  /** The user opened the assistant: an ended job no longer shows its icon. */
  const markSeen = useCallback(() => {
    if (tracked && job?.finished && !tracked.seen) {
      track({ ...tracked, seen: true });
    }
  }, [tracked, job?.finished, track]);

  const dismiss = useCallback(() => track(null), [track]);

  return {
    tracked,
    job,
    /** Shown under the open button: running, or ended and not seen yet. */
    showStatus: Boolean(job && (!job.finished || !tracked?.seen)),
    markSeen,
    dismiss,
  };
}

/** One line: where the job is, or how it ended (the job list's wording). */
export function useJobStatusText() {
  const { t } = useTranslation();
  return (job: JobState) => {
    const outcome = jobOutcome(job);
    if (outcome === 'running') {
      return t('assistant.jobProgress', {
        title: job.title,
        done: job.done,
        total: job.total || '?',
      });
    }
    const key =
      outcome === 'finished'
        ? 'assistantJob.finished'
        : outcome === 'stopped'
          ? 'assistantJob.stopped'
          : 'assistantJob.failed';
    return t(key, { title: job.title, count: job.drafts });
  };
}
