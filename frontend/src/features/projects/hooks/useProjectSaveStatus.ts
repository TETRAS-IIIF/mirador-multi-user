import { useCallback, useEffect, useRef, useState } from 'react';

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';

/** What the workspace shows: a reader's workspace is never saved. */
export type SaveStatusDisplay = SaveStatus | 'readOnly';

/**
 * The parts of the Mirador state that the user changes: windows, views,
 * layout, settings. Fetched data (manifests, image info, annotations) is left
 * out: it changes while it loads, not because of the user.
 */
const EDITABLE_KEYS = [
  'catalog',
  'companionWindows',
  'config',
  'elasticLayout',
  'layers',
  'viewers',
  'windows',
  'workspace',
] as const;

type MiradorState = object | undefined | null;

export interface MiradorStore {
  getState: () => MiradorState;
  subscribe: (listener: () => void) => () => void;
}

const editableSlices = (state: MiradorState) =>
  EDITABLE_KEYS.map((key) => (state as Record<string, unknown> | null)?.[key]);

export const serializeEditableState = (state: MiradorState) =>
  JSON.stringify(editableSlices(state).map((slice) => slice ?? null));

/**
 * Save status of the project workspace.
 *
 * Dirty means the Mirador state differs from the last saved one. The store is
 * watched, but the comparison only runs (after `debounceMs`) when one of the
 * editable slices changed by reference: Redux keeps unchanged slices.
 *
 * Call `beginSave(state)` with the state being saved, then `endSave(ok)`.
 */
export const useProjectSaveStatus = (
  store: MiradorStore | undefined,
  debounceMs = 300,
) => {
  const [isDirty, setIsDirty] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'saving' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const savedRef = useRef<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const storeRef = useRef(store);
  storeRef.current = store;

  const compare = useCallback(() => {
    const current = storeRef.current;
    if (!current || savedRef.current === null) return;
    setIsDirty(serializeEditableState(current.getState()) !== savedRef.current);
  }, []);

  useEffect(() => {
    if (!store) return;
    // The state the workspace opened with is the saved one.
    savedRef.current = serializeEditableState(store.getState());
    setIsDirty(false);
    setPhase('idle');
    setLastSavedAt(null);

    let lastSlices = editableSlices(store.getState());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = store.subscribe(() => {
      const slices = editableSlices(store.getState());
      if (slices.every((slice, index) => slice === lastSlices[index])) return;
      lastSlices = slices;
      clearTimeout(timer);
      timer = setTimeout(compare, debounceMs);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [store, compare, debounceMs]);

  const beginSave = useCallback((state: MiradorState) => {
    pendingRef.current = serializeEditableState(state);
    setPhase('saving');
  }, []);

  const endSave = useCallback(
    (ok: boolean) => {
      if (ok) {
        savedRef.current = pendingRef.current;
        setLastSavedAt(Date.now());
        setPhase('idle');
        // Changes made while saving stay unsaved.
        compare();
      } else {
        setPhase('error');
      }
      pendingRef.current = null;
    },
    [compare],
  );

  const status: SaveStatus =
    phase === 'saving'
      ? 'saving'
      : phase === 'error'
        ? 'error'
        : isDirty
          ? 'dirty'
          : 'saved';

  return { status, lastSavedAt, beginSave, endSave };
};

/**
 * Calls the latest `save` every `intervalMs` while `enabled`. The interval
 * reads `save` through a ref, so it never runs a stale one.
 */
export const useAutosave = (
  save: () => unknown,
  enabled: boolean,
  intervalMs = 50_000,
) => {
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      saveRef.current();
    }, intervalMs);
    return () => clearInterval(id);
  }, [enabled, intervalMs]);
};
