import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RejectionReason } from '../../mirador/api/annotationApi';
import type { Project } from '../../projects/types/types';
import type { ProvenanceSource } from '../provenance';
import { reviewWithUndo } from '../reviewUndo';

/** One annotation to review, wherever the queue is shown. */
export interface ReviewItem {
  projectId: number;
  id: string;
  /** The W3C annotation. */
  content: Record<string, unknown>;
  /** `mmu:version` loaded, when not in the content: saves check it. */
  version?: string;
  canvasId: string;
  /** Written by the assistant: labelled "Suggested by AI, not yet checked". */
  fromAssistant: boolean;
  /** Row fields for "Suggested by AI (<model>) · not yet checked". */
  provenance?: ProvenanceSource;
  /** Second line under the text: canvas, batch, project… */
  context?: string;
  /** The project, to find the canvas picture for the crop. */
  project?: Project;
}

export type QueueAction = 'accept' | 'reject';
export type Rejection = { reason?: RejectionReason; comment?: string };

/** What the queue knows of an item it acted on. */
export type ItemStatus =
  | { kind: 'syncing' }
  | { kind: 'done' }
  | {
      kind: 'failed';
      action: QueueAction;
      rejection?: Rejection;
      message: string;
    };

export const itemKey = (item: Pick<ReviewItem, 'projectId' | 'id'>) =>
  `${item.projectId}:${item.id}`;

/**
 * State of the review queue: the focused item, the selection, and the
 * accept / reject actions. Actions are optimistic: the item leaves the list
 * and the focus moves to the next one at once; the request runs in the
 * background. A failed item comes back in place with its error (Retry). A
 * toast offers to undo for 10 seconds.
 */
export function useReviewQueue(
  items: ReviewItem[],
  {
    onChanged,
  }: {
    /** After an action and after its undo, with the items concerned. */
    onChanged?: (items: ReviewItem[]) => unknown;
  } = {},
) {
  const { t } = useTranslation();
  const [statuses, setStatuses] = useState<Map<string, ItemStatus>>(
    () => new Map(),
  );
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const lastIndex = useRef(0);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  /** Items still to review: those being saved or done are hidden. */
  const visible = useMemo(
    () =>
      items.filter((item) => {
        const status = statuses.get(itemKey(item));
        return !status || status.kind === 'failed';
      }),
    [items, statuses],
  );
  const keys = useMemo(() => visible.map(itemKey), [visible]);

  // Forget the items the list no longer has (reloaded after the action).
  useEffect(() => {
    const present = new Set(items.map(itemKey));
    setStatuses((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const [key, status] of prev) {
        if (status.kind !== 'syncing' && !present.has(key)) {
          next.delete(key);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items]);

  const index = focusedKey === null ? -1 : keys.indexOf(focusedKey);
  if (index >= 0) lastIndex.current = index;

  // The focused item went away (accepted, filtered out…): the one in its
  // place, or the first one.
  useEffect(() => {
    if (keys.length === 0) {
      if (focusedKey !== null) setFocusedKey(null);
      return;
    }
    if (focusedKey === null || !keys.includes(focusedKey)) {
      setFocusedKey(keys[Math.min(lastIndex.current, keys.length - 1)]);
    }
  }, [keys, focusedKey]);

  const focused = index >= 0 ? visible[index] : undefined;

  const next = useCallback(() => {
    if (keys.length) setFocusedKey(keys[Math.min(index + 1, keys.length - 1)]);
  }, [keys, index]);
  const previous = useCallback(() => {
    if (keys.length) setFocusedKey(keys[Math.max(index - 1, 0)]);
  }, [keys, index]);

  const toggle = useCallback((key: string) => {
    setSelected((prev) => {
      const out = new Set(prev);
      if (out.has(key)) out.delete(key);
      else out.add(key);
      return out;
    });
  }, []);

  const selectedVisible = useMemo(
    () => visible.filter((item) => selected.has(itemKey(item))),
    [visible, selected],
  );
  const allSelected =
    visible.length > 0 && selectedVisible.length === visible.length;
  const toggleAll = useCallback(() => {
    setSelected((prev) => {
      const out = new Set(prev);
      for (const key of keys) {
        if (allSelected) out.delete(key);
        else out.add(key);
      }
      return out;
    });
  }, [keys, allSelected]);

  const setStatus = (entries: [string, ItemStatus | null][]) =>
    setStatuses((prev) => {
      const out = new Map(prev);
      for (const [key, status] of entries) {
        if (status) out.set(key, status);
        else out.delete(key);
      }
      return out;
    });

  /** Accepts or rejects items at once; the server is told in the background. */
  const decide = useCallback(
    (action: QueueAction, targets: ReviewItem[], rejection?: Rejection) => {
      if (targets.length === 0) return Promise.resolve();
      const targetKeys = new Set(targets.map(itemKey));
      // The focus moves on at once: next item, else the previous one.
      if (focusedKey !== null && targetKeys.has(focusedKey)) {
        const after = keys.slice(index + 1).find((k) => !targetKeys.has(k));
        const before = keys
          .slice(0, Math.max(index, 0))
          .reverse()
          .find((k) => !targetKeys.has(k));
        setFocusedKey(after ?? before ?? null);
      }
      setSelected((prev) => {
        const out = new Set(prev);
        targetKeys.forEach((k) => out.delete(k));
        return out;
      });
      setStatus([...targetKeys].map((k) => [k, { kind: 'syncing' }]));

      const failAll = (message: string) =>
        setStatus(
          [...targetKeys].map((k) => [
            k,
            { kind: 'failed', action, rejection, message },
          ]),
        );
      let first = true;
      return reviewWithUndo(
        action,
        targets.map(({ projectId, id }) => ({ projectId, id })),
        {
          t,
          ...rejection,
          onChanged: async (outcome) => {
            if (first) {
              first = false;
              const failed = new Map(
                outcome.failed.map((f) => [itemKey(f), f.message]),
              );
              setStatus(
                [...targetKeys].map((k) => [
                  k,
                  failed.has(k)
                    ? {
                        kind: 'failed',
                        action,
                        rejection,
                        message: failed.get(k)!,
                      }
                    : { kind: 'done' },
                ]),
              );
            } else {
              // Undone: back in the list once it is reloaded.
              setStatus(outcome.done.map((d) => [itemKey(d), null]));
            }
            const changed = targets.filter(
              (item) =>
                !outcome.failed.some((f) => itemKey(f) === itemKey(item)),
            );
            if (changed.length) await onChangedRef.current?.(changed);
          },
        },
      )
        .then(() => undefined)
        .catch((error: unknown) => {
          console.error(error);
          failAll(String(error));
        });
    },
    [focusedKey, keys, index, t],
  );

  /** Tries a failed action again. */
  const retry = useCallback(
    (item: ReviewItem) => {
      const status = statuses.get(itemKey(item));
      if (status?.kind !== 'failed') return Promise.resolve();
      return decide(status.action, [item], status.rejection);
    },
    [statuses, decide],
  );

  return {
    visible,
    focused,
    focusedKey: focused ? focusedKey : null,
    index,
    focus: setFocusedKey,
    next,
    previous,
    selected,
    selectedVisible,
    allSelected,
    toggle,
    toggleAll,
    clearSelection: useCallback(() => setSelected(new Set()), []),
    statusOf: (item: ReviewItem) => statuses.get(itemKey(item)),
    syncing: [...statuses.values()].some((s) => s.kind === 'syncing'),
    decide,
    retry,
  };
}
