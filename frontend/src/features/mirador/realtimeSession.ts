/* eslint-disable @typescript-eslint/no-explicit-any -- Mirador's Redux state is untyped. */
import { getVisibleCanvasIds } from 'mirador';
import { queryClient } from '../../lib/react-query.ts';
import { ANNOTATIONS_QUERY_KEY } from '../annotations/hooks/useAnnotationSearch.ts';
import { getShowDrafts } from '../assistant/draftsState.ts';
import {
  canvasIdOfPage,
  isEditing,
  newKnownVersions,
  refreshChanged,
  storedPages,
  type KnownVersions,
} from './plugins/liveRefreshPlugin.tsx';
import {
  createRealtimeClient,
  type RealtimeClient,
  type RealtimeEvent,
} from './realtimeClient.ts';

/**
 * Applies the realtime events of one project to its Mirador viewer (phase 1
 * of the collaboration design, issue #1082). One session per viewer, started
 * from the Mirador component:
 *
 * - an annotation event for a visible canvas re-reads that canvas page
 *   through `refreshChanged` (the liveRefreshPlugin path: version token,
 *   MMUAdapter read, `receiveAnnotation` only when the fingerprint moved),
 *   debounced per canvas so a burst of events costs one refetch;
 * - our own writes are not double-rendered: the adapter already re-read the
 *   page on save, so the fingerprint matches and nothing is dispatched (the
 *   issue's "rely on the fingerprint check" option — skipping `by.id` would
 *   also hide the assistant's drafts, which carry our own user id);
 * - draft events (`status: 'draft'`) are applied only when `getShowDrafts`
 *   is on for the project; an accepted assistant annotation keeps
 *   `origin: 'ai'` but is published, so it is always applied;
 * - batch events invalidate the runs queries of AssistantRunsView
 *   (`listMyRuns`) and the annotations page queries;
 * - like the polling safety net, refreshes pause while an annotation editor
 *   is open on the canvas or the tab is hidden, and flush when that clears;
 * - events for canvases that are not visible are ignored (navigating there
 *   loads the page fresh, and the 60 s poll covers the rest).
 */

/** Burst of events for one canvas coalesced into one refetch. */
export const REALTIME_DEBOUNCE_MS = 1000;

/** The slice of a Mirador store this session needs. */
export type RealtimeStore = {
  getState: () => any;
  dispatch: (action: any) => void;
  subscribe: (listener: () => void) => () => void;
};

export type RealtimeSessionOptions = {
  store: RealtimeStore;
  projectId: number;
  /** Client factory, injectable for tests. */
  clientFactory?: (
    onEvent: (event: RealtimeEvent) => void,
  ) => RealtimeClient;
  debounceMs?: number;
};

type ViewSnapshot = {
  canvasIds: string[];
  /** canvasId → some window showing it has an annotation editor open. */
  editingByCanvas: Map<string, boolean>;
  pages: Record<string, any>;
};

export function startRealtimeSession({
  store,
  projectId,
  clientFactory = (onEvent) => createRealtimeClient({ onEvent }),
  debounceMs = REALTIME_DEBOUNCE_MS,
}: RealtimeSessionOptions): () => void {
  const known: KnownVersions = newKnownVersions();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Canvases whose refresh was deferred (editing, hidden tab). */
  const pending = new Set<string>();
  let latestState = store.getState();
  let stopped = false;

  /** Visible canvases across all windows, with their editing state. */
  const snapshot = (state: any): ViewSnapshot => {
    const canvasIds: string[] = [];
    const editingByCanvas = new Map<string, boolean>();
    for (const windowId of Object.keys(state?.windows ?? {})) {
      const ids: string[] = getVisibleCanvasIds(state, { windowId }) ?? [];
      const editing = isEditing(state, windowId);
      for (const id of ids) {
        if (!editingByCanvas.has(id)) canvasIds.push(id);
        editingByCanvas.set(id, (editingByCanvas.get(id) ?? false) || editing);
      }
    }
    return { canvasIds, editingByCanvas, pages: storedPages(state, canvasIds) };
  };

  const refresh = async (canvasId: string) => {
    if (stopped) return;
    const view = snapshot(latestState);
    if (!view.canvasIds.includes(canvasId)) return;
    if (view.editingByCanvas.get(canvasId)) {
      pending.add(canvasId);
      return;
    }
    if (document.visibilityState === 'hidden') {
      pending.add(canvasId);
      return;
    }
    pending.delete(canvasId);
    try {
      await refreshChanged(
        store.dispatch,
        projectId,
        [canvasId],
        view.pages,
        known,
      );
    } catch (error) {
      // Offline or logged out: the polling safety net tries again later.
      console.warn(
        'realtime: refresh failed for canvas %s: %s',
        canvasId,
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  const schedule = (canvasId: string) => {
    const existing = timers.get(canvasId);
    if (existing) clearTimeout(existing);
    timers.set(
      canvasId,
      setTimeout(() => {
        timers.delete(canvasId);
        void refresh(canvasId);
      }, debounceMs),
    );
  };

  /** Refreshes the deferred canvases that are not blocked any more. */
  const flushPending = () => {
    if (stopped || pending.size === 0) return;
    if (document.visibilityState === 'hidden') return;
    const view = snapshot(latestState);
    for (const canvasId of [...pending]) {
      if (!view.canvasIds.includes(canvasId)) {
        pending.delete(canvasId);
        continue;
      }
      if (view.editingByCanvas.get(canvasId)) continue;
      pending.delete(canvasId);
      void refresh(canvasId);
    }
  };

  const invalidateRuns = () => {
    // The runs view (listMyRuns) and the annotations page update live.
    void queryClient.invalidateQueries({
      queryKey: [...ANNOTATIONS_QUERY_KEY, 'runs'],
    });
    void queryClient.invalidateQueries({ queryKey: ANNOTATIONS_QUERY_KEY });
  };

  const handleEvent = (event: RealtimeEvent) => {
    if (stopped || event.projectId !== projectId) return;
    if (event.kind === 'batch') {
      invalidateRuns();
      return;
    }
    const canvasId = canvasIdOfPage(event.annotationPageId);
    if (!canvasId) return;
    const view = snapshot(latestState);
    if (!view.canvasIds.includes(canvasId)) return;
    // Assistant drafts stay hidden while the project's switch is off.
    if (event.status === 'draft' && !getShowDrafts(projectId)) return;
    schedule(canvasId);
  };

  const client = clientFactory(handleEvent);
  client.subscribe(projectId);

  const unsubscribeStore = store.subscribe(() => {
    latestState = store.getState();
    flushPending();
  });
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') flushPending();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    stopped = true;
    unsubscribeStore();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    pending.clear();
    client.close();
  };
}
