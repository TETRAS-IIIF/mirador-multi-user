import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('mirador', () => ({
  getVisibleCanvasIds: (state: any, { windowId }: { windowId: string }) =>
    state?.windows?.[windowId]?.visibleCanvases ?? [],
  receiveAnnotation: (canvasId: string, pageId: string, json: unknown) => ({
    type: 'RECEIVE_ANNOTATION',
    canvasId,
    pageId,
    json,
  }),
}));
vi.mock('./api/gettingAnnotationPage.ts', () => ({
  gettingAnnotationPage: vi.fn(),
}));
vi.mock('./api/annotationApi.ts', () => ({
  getPageVersions: vi.fn(),
}));
vi.mock('../assistant/draftsState.ts', () => ({
  getShowDrafts: vi.fn(() => false),
}));

import { gettingAnnotationPage } from './api/gettingAnnotationPage.ts';
import { getPageVersions } from './api/annotationApi.ts';
import { getShowDrafts } from '../assistant/draftsState.ts';
import { queryClient } from '../../lib/react-query.ts';
import { ANNOTATIONS_QUERY_KEY } from '../annotations/hooks/useAnnotationSearch.ts';
import type { RealtimeEvent } from './realtimeClient.ts';
import {
  REALTIME_DEBOUNCE_MS,
  startRealtimeSession,
  type RealtimeStore,
} from './realtimeSession.ts';

const page = (...ids: string[]) => ({
  id: 'c1/annotationPage',
  type: 'AnnotationPage',
  items: ids.map((id) => ({ id })),
});

const annotationEvent = (
  overrides: Record<string, unknown> = {},
): RealtimeEvent => ({
  kind: 'annotation',
  v: 1,
  projectId: 7,
  annotationPageId: 'c1/annotationPage',
  annotationId: 'a1',
  action: 'created',
  origin: 'human',
  by: { id: 2, name: 'Bob' },
  ...overrides,
}) as RealtimeEvent;

const batchEvent = (overrides: Record<string, unknown> = {}): RealtimeEvent =>
  ({
    kind: 'batch',
    v: 1,
    projectId: 7,
    batchId: 3,
    action: 'status',
    status: 'done',
    by: { id: 2, name: 'Bob' },
    ...overrides,
  }) as RealtimeEvent;

/** A minimal Mirador-like store, with a way to change the state. */
function makeStore(initialState: any) {
  let state = initialState;
  const listeners = new Set<() => void>();
  const store: RealtimeStore & { setState: (next: any) => void } = {
    getState: () => state,
    dispatch: vi.fn(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setState: (next: any) => {
      state = next;
      listeners.forEach((listener) => listener());
    },
  };
  return store;
}

const stateWith = (overrides: Record<string, unknown> = {}) => ({
  windows: { w1: { companionWindowIds: [], visibleCanvases: ['c1'] } },
  companionWindows: {},
  annotations: { c1: { 'c1/annotationPage': { json: page('a') } } },
  ...overrides,
});

const editingState = () =>
  stateWith({
    windows: {
      w1: {
        companionWindowIds: ['cw1'],
        visibleCanvases: ['c1'],
      },
    },
    companionWindows: { cw1: { content: 'annotationCreation' } },
  });

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

describe('realtime session', () => {
  let store: ReturnType<typeof makeStore>;
  let eventHandler: (event: RealtimeEvent) => void;
  let fakeClient: { subscribe: any; close: any; isConnected: () => boolean };
  let stop: () => void;
  let tokens: Record<string, string>;
  let invalidateSpy: ReturnType<typeof vi.spyOn>;

  const start = (state = stateWith(), debounceMs = 20) => {
    store = makeStore(state);
    fakeClient = {
      subscribe: vi.fn(),
      close: vi.fn(),
      isConnected: () => true,
    };
    stop = startRealtimeSession({
      store,
      projectId: 7,
      debounceMs,
      clientFactory: (onEvent) => {
        eventHandler = onEvent;
        return fakeClient;
      },
    });
  };

  const served = (json: object) =>
    vi.mocked(gettingAnnotationPage).mockResolvedValue([{ content: json }]);

  beforeEach(() => {
    vi.clearAllMocks();
    tokens = { 'c1/annotationPage': 'v1' };
    vi.mocked(getShowDrafts).mockReturnValue(false);
    vi.mocked(getPageVersions).mockImplementation(async (_p, ids) =>
      Object.fromEntries(
        ids.filter((id) => id in tokens).map((id) => [id, tokens[id]]),
      ),
    );
    invalidateSpy = vi
      .spyOn(queryClient, 'invalidateQueries')
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    stop?.();
    invalidateSpy.mockRestore();
  });

  it('subscribes the client to the project', () => {
    start();
    expect(fakeClient.subscribe).toHaveBeenCalledWith(7);
  });

  it('re-reads a visible canvas page after an event, debounced', async () => {
    start();
    served(page('a', 'b'));
    eventHandler(annotationEvent());
    // Debounced: nothing yet.
    expect(gettingAnnotationPage).not.toHaveBeenCalled();
    await sleep(60);
    expect(getPageVersions).toHaveBeenCalledWith(
      7,
      ['c1/annotationPage'],
      false,
    );
    expect(gettingAnnotationPage).toHaveBeenCalledWith(
      'c1/annotationPage',
      7,
      false,
    );
    expect(store.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'RECEIVE_ANNOTATION',
        canvasId: 'c1',
        json: page('a', 'b'),
      }),
    );
  });

  it('coalesces a burst of events for one canvas into one refetch', async () => {
    start();
    served(page('a', 'b'));
    eventHandler(annotationEvent({ id: 1 }));
    await sleep(10);
    eventHandler(annotationEvent({ id: 2 }));
    eventHandler(annotationEvent({ id: 3 }));
    await sleep(60);
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it('ignores events for canvases that are not visible, and other projects', async () => {
    start();
    served(page('a', 'b'));
    eventHandler(annotationEvent({ annotationPageId: 'c2/annotationPage' }));
    eventHandler(annotationEvent({ projectId: 8 }));
    await sleep(60);
    expect(getPageVersions).not.toHaveBeenCalled();
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('applies draft events only when showDrafts is on', async () => {
    start();
    served(page('a', 'b'));
    const draft = annotationEvent({
      origin: 'ai',
      action: 'created',
      status: 'draft',
    });

    vi.mocked(getShowDrafts).mockReturnValue(false);
    eventHandler(draft);
    await sleep(60);
    expect(gettingAnnotationPage).not.toHaveBeenCalled();

    vi.mocked(getShowDrafts).mockReturnValue(true);
    eventHandler(draft);
    await sleep(60);
    expect(gettingAnnotationPage).toHaveBeenCalledWith(
      'c1/annotationPage',
      7,
      true,
    );
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it.each(['accepted', 'updated', 'deleted'])(
    'applies a published assistant annotation with drafts hidden (%s)',
    async (action) => {
      start();
      served(page('a', 'b'));
      eventHandler(
        annotationEvent({ origin: 'ai', action, status: 'published' }),
      );
      await sleep(60);
      expect(store.dispatch).toHaveBeenCalledTimes(1);
    },
  );

  it('does not double-render our own writes: the fingerprint already matches', async () => {
    // The adapter re-read the page on our save: the viewer already shows it.
    start(stateWith({
      annotations: { c1: { 'c1/annotationPage': { json: page('a', 'b') } } },
    }));
    served(page('a', 'b'));
    tokens = { 'c1/annotationPage': 'v2' }; // the version moved on our save
    eventHandler(
      annotationEvent({ by: { id: 1, name: 'Me' }, action: 'updated' }),
    );
    await sleep(60);
    // The refetch happens, but nothing is dispatched: no double render.
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    expect(store.dispatch).not.toHaveBeenCalled();

    // Someone else saved since: the fingerprint moves, the viewer updates.
    served(page('a', 'b', 'c'));
    tokens = { 'c1/annotationPage': 'v3' };
    eventHandler(annotationEvent({ id: 9, by: { id: 2, name: 'Bob' } }));
    await sleep(60);
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it('applies deletions: the re-read page is empty and dispatched', async () => {
    start();
    served(page());
    eventHandler(annotationEvent({ action: 'deleted' }));
    await sleep(60);
    expect(store.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ json: page() }),
    );
  });

  it('invalidates the runs and annotations queries on batch events', async () => {
    start();
    eventHandler(batchEvent());
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [...ANNOTATIONS_QUERY_KEY, 'runs'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ANNOTATIONS_QUERY_KEY,
    });
    // No canvas refetch for a batch event.
    await sleep(60);
    expect(getPageVersions).not.toHaveBeenCalled();
  });

  it('defers the refresh while an editor is open, and flushes when it closes', async () => {
    start(editingState());
    served(page('a', 'b'));
    eventHandler(annotationEvent());
    await sleep(60);
    expect(gettingAnnotationPage).not.toHaveBeenCalled();

    store.setState(stateWith());
    await sleep(60);
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it('defers while the tab is hidden, and flushes when it is visible again', async () => {
    start();
    served(page('a', 'b'));
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    eventHandler(annotationEvent());
    await sleep(60);
    expect(gettingAnnotationPage).not.toHaveBeenCalled();

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await sleep(60);
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });

  it('stops cleanly: closes the client and ignores later events', async () => {
    start();
    served(page('a', 'b'));
    stop();
    expect(fakeClient.close).toHaveBeenCalled();
    eventHandler(annotationEvent());
    await sleep(60);
    expect(getPageVersions).not.toHaveBeenCalled();
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('exposes a one-second debounce by default', () => {
    expect(REALTIME_DEBOUNCE_MS).toBe(1000);
  });
});
