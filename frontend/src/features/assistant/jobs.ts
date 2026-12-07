import type { TFunction } from 'i18next';
import type { AssistantEvent } from './api.ts';

const labelOf = (label: unknown): string => {
  if (!label) return '';
  if (typeof label === 'string') return label;
  if (Array.isArray(label)) return label.map(labelOf).join(' ');
  if (typeof label === 'object') {
    const map = label as Record<string, unknown>;
    if ('@value' in map) return String(map['@value']);
    const values = map.none ?? map.en ?? Object.values(map)[0];
    return labelOf(values);
  }
  return String(label);
};

/** Manifests loaded in Mirador (the project's workspace), with their label. */
export function workspaceManifests(viewer: {
  store?: { getState: () => { manifests?: Record<string, unknown> } };
}) {
  const manifests = viewer?.store?.getState()?.manifests ?? {};
  return Object.entries(
    manifests as Record<string, { json?: { label?: unknown } }>,
  )
    .filter(([, m]) => m?.json)
    .map(([id, m]) => ({ id, label: labelOf(m.json?.label) || id }));
}

/** What the panel shows of a background job. */
export type JobState = {
  runId: string;
  title: string;
  done: number;
  total: number;
  /** Canvas being annotated. */
  label?: string;
  drafts: number;
  /** The batch its drafts are written in (known from the first draft). */
  batchId?: number | null;
  /** What the job has cost so far, in USD (from its `usage` events). */
  costUsd?: number;
  /** What the job dialog estimated, when it was started from this page. */
  estimateUsd?: number | null;
  finished: boolean;
  stopReason: string | null;
  error?: string;
};

export const newJob = (
  runId: string,
  title: string,
  estimateUsd: number | null = null,
): JobState => ({
  runId,
  title,
  done: 0,
  total: 0,
  drafts: 0,
  batchId: null,
  costUsd: 0,
  estimateUsd,
  finished: false,
  stopReason: null,
});

/** A cost as shown to the user: dollars with cents (`0.31`). */
export const formatUsd = (usd: number) => usd.toFixed(2);

/**
 * "Cost: $0.31" (with the estimate when the job dialog gave one); null
 * while there is nothing to show.
 */
export function jobCostText(job: JobState, t: TFunction): string | null {
  const cost = job.costUsd ?? 0;
  if (job.estimateUsd != null) {
    return t('assistantJob.costWithEstimate', {
      cost: formatUsd(cost),
      estimate: formatUsd(job.estimateUsd),
    });
  }
  return cost > 0 ? t('assistantJob.cost', { cost: formatUsd(cost) }) : null;
}

/** The job after one of its events. */
export function applyJobEvent(job: JobState, event: AssistantEvent): JobState {
  switch (event.type) {
    case 'progress':
      return {
        ...job,
        done: event.done,
        total: event.total,
        label: event.label,
      };
    case 'draft':
      return {
        ...job,
        drafts: job.drafts + 1,
        batchId: job.batchId ?? event.batchId,
      };
    case 'usage':
      // The job's running total, not this call's cost.
      return { ...job, costUsd: event.costUsd };
    case 'error':
      return { ...job, error: event.message };
    case 'done':
      return { ...job, finished: true, stopReason: event.stopReason };
    default:
      return job;
  }
}
