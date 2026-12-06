import type { AssistantEvent, FieldChange } from './api.ts';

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
  | { kind: 'run'; model: string }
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
  | { kind: 'error'; message: string };

export type StepItem = Extract<Item, { kind: 'step' }>;

/** Appends streamed text to the answer being written, or starts one. */
export function withTextDelta(items: Item[], delta: string): Item[] {
  const last = items[items.length - 1];
  if (last?.kind === 'assistant') {
    return [...items.slice(0, -1), { ...last, text: last.text + delta }];
  }
  return [...items, { kind: 'assistant', text: delta }];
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
  state: 'accepted' | 'rejected',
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
