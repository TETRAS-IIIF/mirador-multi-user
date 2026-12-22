import type { AssistantEvent, FieldChange } from './api.ts';
import { type AnnotationSource, webUrl } from '../annotations/sources.ts';

/** A draft the assistant wrote, with the project it was asked in. */
export type DraftEvent = Extract<AssistantEvent, { type: 'draft' }> & {
  projectId?: number;
};
export type DraftState = 'pending' | 'accepted' | 'rejected';

/** One entry of the assistant panel's conversation. */
export type Item =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string }
  /** Start of an answer: which model writes it. */
  | { kind: 'run'; model: string; ownKey?: boolean }
  /** After an answer: thumbs up / down. */
  | { kind: 'feedback'; runId: string }
  | { kind: 'step'; id: string; label: string; status: string; detail?: string }
  | {
      kind: 'draft';
      draft: DraftEvent;
      state: DraftState;
    }
  | {
      kind: 'confirm';
      callId: string;
      message: string;
      costUsd: number;
      changes?: FieldChange[];
      answer?: boolean;
    }
  | { kind: 'saved'; changes: FieldChange[] }
  | {
      kind: 'manifest';
      diff: Extract<AssistantEvent, { type: 'manifest_diff' }>;
      /** Already put in the manifest form. */
      applied?: boolean;
    }
  | {
      kind: 'publish_plan';
      plan: Extract<AssistantEvent, { type: 'publish_plan' }>;
    }
  | { kind: 'error'; message: string }
  /** Web pages the answer above cited. */
  | { kind: 'citations'; citations: AnnotationSource[] };

export type StepItem = Extract<Item, { kind: 'step' }>;

/** Appends streamed text to the answer being written, or starts one. */
export function withTextDelta(items: Item[], delta: string): Item[] {
  const last = items[items.length - 1];
  if (last?.kind === 'assistant') {
    return [...items.slice(0, -1), { ...last, text: last.text + delta }];
  }
  return [...items, { kind: 'assistant', text: delta }];
}

/**
 * Puts the web pages an answer cited right under that answer: the last text
 * of the current run (after its `run` item), else at the end. Only http(s)
 * URLs, each once; nothing is added when none is left.
 */
export function withCitations(items: Item[], citations: unknown): Item[] {
  const seen = new Set<string>();
  const list: AnnotationSource[] = [];
  for (const c of Array.isArray(citations) ? citations : []) {
    const url = webUrl((c as { url?: unknown } | null)?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = (c as { title?: unknown }).title;
    list.push({
      url,
      title: typeof title === 'string' && title.trim() ? title.trim() : null,
    });
  }
  if (list.length === 0) return items;
  const item: Item = { kind: 'citations', citations: list };
  let start = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].kind === 'run') {
      start = i;
      break;
    }
  }
  for (let i = items.length - 1; i >= start; i--) {
    if (items[i].kind === 'assistant') {
      return [...items.slice(0, i + 1), item, ...items.slice(i + 1)];
    }
  }
  return [...items, item];
}

/** Adds a step, or updates it in place when it is already listed. */
export function withStep(items: Item[], step: StepItem): Item[] {
  const index = items.findIndex((i) => i.kind === 'step' && i.id === step.id);
  if (index < 0) return [...items, step];
  const next = [...items];
  next[index] = step;
  return next;
}

/** Marks a draft accepted or rejected. */
export function withDraftState(
  items: Item[],
  annotationId: string,
  state: DraftState,
): Item[] {
  return items.map((i) =>
    i.kind === 'draft' && i.draft.annotationId === annotationId
      ? { ...i, state }
      : i,
  );
}

/** Replaces a draft's content after it was edited. */
export function withEditedDraft(items: Item[], edited: DraftEvent): Item[] {
  return items.map((i) =>
    i.kind === 'draft' && i.draft.annotationId === edited.annotationId
      ? { ...i, draft: edited }
      : i,
  );
}

/** Step label of `revise_draft` (mmu-agents-backend `stepLabel`). */
export const REVISE_DRAFT_STEP = 'Fixing a draft';

/** Draft cards still pending get the content the server now has. */
export function withRefreshedDrafts(
  items: Item[],
  rows: { id: string; content: Record<string, unknown> }[],
): Item[] {
  const byId = new Map(rows.map((r) => [r.id, r.content]));
  let changed = false;
  const next = items.map((i) => {
    if (i.kind !== 'draft' || i.state !== 'pending') return i;
    const content = byId.get(i.draft.annotationId);
    if (!content || content === i.draft.annotation) return i;
    changed = true;
    return { ...i, draft: { ...i.draft, annotation: content } };
  });
  return changed ? next : items;
}
