import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('socket.io-client', () => ({ io: vi.fn() }));

import { io } from 'socket.io-client';
import storage from '../../utils/storage.ts';
import {
  createRealtimeClient,
  parseCatchUpPage,
  parseRealtimeEvent,
  realtimeUrl,
  REFUSED_RETRY_MAX_MS,
  REFUSED_RETRY_MS,
  type RealtimeClient,
  type RealtimeEvent,
} from './realtimeClient.ts';

type Handler = (...args: unknown[]) => void;

// Some test environments (CI) have no localStorage: use an in-memory one.
const memoryStorage = (() => {
  let items: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in items ? items[key] : null),
    setItem: (key: string, value: string) => {
      items[key] = String(value);
    },
    removeItem: (key: string) => {
      delete items[key];
    },
    clear: () => {
      items = {};
    },
  };
})();

/** A fake socket.io socket: handlers fire only when the test says so. */
function makeFakeSocket() {
  const handlers = new Map<string, Set<Handler>>();
  const managerHandlers = new Map<string, Set<Handler>>();
  const add = (map: Map<string, Set<Handler>>, event: string, cb: Handler) => {
    if (!map.has(event)) map.set(event, new Set());
    map.get(event)!.add(cb);
  };
  const fire = (map: Map<string, Set<Handler>>, event: string, ...args: any[]) => {
    for (const cb of [...(map.get(event) ?? [])]) cb(...args);
  };
  const socket: any = {
    auth: {} as Record<string, unknown>,
    connected: false,
    on: vi.fn((event: string, cb: Handler) => {
      add(handlers, event, cb);
      return socket;
    }),
    off: vi.fn((event: string, cb?: Handler) => {
      if (cb) handlers.get(event)?.delete(cb);
      else handlers.delete(event);
      return socket;
    }),
    emit: vi.fn(),
    connect: vi.fn(() => socket),
    disconnect: vi.fn(() => {
      socket.connected = false;
      return socket;
    }),
    removeAllListeners: vi.fn(() => {
      handlers.clear();
      return socket;
    }),
    io: {
      on: vi.fn((event: string, cb: Handler) => {
        add(managerHandlers, event, cb);
        return socket.io;
      }),
      off: vi.fn((event: string, cb?: Handler) => {
        if (cb) managerHandlers.get(event)?.delete(cb);
        else managerHandlers.delete(event);
        return socket.io;
      }),
    },
  };
  return {
    socket,
    fire: (event: string, ...args: any[]) => fire(handlers, event, ...args),
    fireManager: (event: string, ...args: any[]) =>
      fire(managerHandlers, event, ...args),
  };
}

const annotationEvent = (overrides: Record<string, unknown> = {}) => ({
  v: 1,
  id: 5,
  projectId: 7,
  annotationPageId: 'c1/annotationPage',
  annotationId: 'a1',
  action: 'created',
  origin: 'human',
  by: { id: 2, name: 'Bob' },
  ...overrides,
});

describe('realtimeUrl', () => {
  it('derives the websocket URL from the backend URL', () => {
    expect(realtimeUrl('http://localhost:3000')).toBe('ws://localhost:3000');
    expect(realtimeUrl('https://api.example.com')).toBe(
      'wss://api.example.com',
    );
  });
});

describe('parseRealtimeEvent', () => {
  it('reads an annotation event and ignores unknown fields', () => {
    const event = parseRealtimeEvent({
      ...annotationEvent(),
      futureField: { nested: true },
    });
    expect(event).toMatchObject({
      kind: 'annotation',
      id: 5,
      projectId: 7,
      annotationPageId: 'c1/annotationPage',
      action: 'created',
      origin: 'human',
      by: { id: 2, name: 'Bob' },
    });
    expect((event as any).futureField).toBeUndefined();
  });

  it('reads a batch event, and prefers the annotation shape when both appear', () => {
    expect(
      parseRealtimeEvent({
        v: 1,
        projectId: 7,
        batchId: 3,
        action: 'status',
        status: 'done',
      }),
    ).toMatchObject({ kind: 'batch', batchId: 3, status: 'done' });
    // Draft annotations carry a batchId too: annotationPageId decides.
    expect(
      parseRealtimeEvent(annotationEvent({ batchId: 3, origin: 'ai' }))
    ).toMatchObject({ kind: 'annotation', batchId: 3 });
  });

  it('skips and logs events whose version is not supported', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseRealtimeEvent(annotationEvent({ v: 2 }))).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      'realtime: skipping event with unsupported version %s',
      2,
    );
    warn.mockRestore();
  });

  it('skips payloads that match no known shape', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseRealtimeEvent(null)).toBeNull();
    expect(parseRealtimeEvent('event')).toBeNull();
    expect(parseRealtimeEvent({ v: 1, projectId: 7 })).toBeNull();
    expect(parseRealtimeEvent({ v: 1, annotationPageId: 'c1' })).toBeNull();
    warn.mockRestore();
  });
});

describe('parseCatchUpPage', () => {
  it('reads the backend answer shape and its next cursor', () => {
    // docs/realtime-events.md (PR #1090): { events: [...], next: <id> | null }.
    expect(parseCatchUpPage({ events: [1, 2], next: 2 })).toEqual({
      events: [1, 2],
      nextCursor: 2,
    });
    expect(parseCatchUpPage({ events: [], next: null })).toEqual({
      events: [],
      nextCursor: null,
    });
  });

  it('tolerates a bare array and the nextCursor/cursor variants', () => {
    expect(
      parseCatchUpPage({ events: [1, 2], nextCursor: 2 }),
    ).toEqual({ events: [1, 2], nextCursor: 2 });
    expect(parseCatchUpPage([1])).toEqual({ events: [1], nextCursor: null });
    expect(parseCatchUpPage({ items: [1], cursor: '4' })).toEqual({
      events: [1],
      nextCursor: 4,
    });
    expect(parseCatchUpPage({ events: [], nextCursor: null })).toEqual({
      events: [],
      nextCursor: null,
    });
    expect(parseCatchUpPage(undefined)).toEqual({
      events: [],
      nextCursor: null,
    });
  });
});

describe('realtime client', () => {
  let fake: ReturnType<typeof makeFakeSocket>;
  let token: string | null;
  let tokenListener: ((token: string | null) => void) | null;
  let onEvent: (event: RealtimeEvent) => void;
  let events: RealtimeEvent[];
  let clients: RealtimeClient[];
  let fetchMock: ReturnType<typeof vi.fn>;

  const makeClient = (overrides: Record<string, unknown> = {}) => {
    const client = createRealtimeClient({
      backendUrl: 'http://backend.test:3000',
      getToken: () => token,
      onTokenChange: (listener: (t: string | null) => void) => {
        tokenListener = listener;
        return () => {
          tokenListener = null;
        };
      },
      onEvent: (event: RealtimeEvent) => {
        events.push(event);
        onEvent(event);
      },
      ...overrides,
    });
    clients.push(client);
    return client;
  };

  /** Connects; by default the server acknowledges the subscribe at once. */
  const connect = (answer: object | null = { ok: true, lastEventId: 0 }) => {
    fake.socket.connected = true;
    fake.fire('connect');
    if (answer) acknowledge(answer);
  };

  /** Answers the latest `subscribe`. */
  const acknowledge = (answer: object) => {
    const call = fake.socket.emit.mock.calls.findLast(
      (c: unknown[]) => c[0] === 'subscribe',
    );
    call?.[2](answer);
  };

  const emptyCatchUp = {
    ok: true,
    json: async () => ({ events: [], next: null }),
  };

  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
    });
    window.localStorage.clear();
    fake = makeFakeSocket();
    vi.mocked(io).mockImplementation(() => fake.socket);
    token = 'tok-1';
    tokenListener = null;
    events = [];
    onEvent = vi.fn();
    clients = [];
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    clients.forEach((client) => client.close());
    storage.clearToken();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('hands the JWT in the handshake auth payload, on the ws URL', () => {
    const client = makeClient();
    client.subscribe(7);
    expect(io).toHaveBeenCalledWith('ws://backend.test:3000', {
      auth: { token: 'tok-1' },
    });
    connect();
    expect(fake.socket.emit).toHaveBeenCalledWith(
      'subscribe',
      { projectId: 7 },
      expect.any(Function),
    );
    expect(client.isConnected()).toBe(true);
  });

  it('does not connect without a token, and connects when one appears', () => {
    token = null;
    const client = makeClient();
    client.subscribe(7);
    expect(io).not.toHaveBeenCalled();
    token = 'tok-2';
    tokenListener?.('tok-2');
    expect(io).toHaveBeenCalledWith('ws://backend.test:3000', {
      auth: { token: 'tok-2' },
    });
  });

  it('re-subscribes on every reconnect and on project change', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.fire('disconnect', 'transport close');
    connect();
    expect(
      fake.socket.emit.mock.calls.filter(
        (call: unknown[]) => call[0] === 'subscribe',
      ),
    ).toHaveLength(2);

    client.subscribe(8);
    expect(fake.socket.emit).toHaveBeenLastCalledWith(
      'subscribe',
      { projectId: 8 },
      expect.any(Function),
    );
  });

  it('unsubscribes the previous project before subscribing the new one', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.socket.emit.mockClear();
    client.subscribe(8);
    expect(
      fake.socket.emit.mock.calls.map((call: unknown[]) => call[0]),
    ).toEqual(['unsubscribe', 'subscribe']);
    expect(fake.socket.emit).toHaveBeenNthCalledWith(1, 'unsubscribe', {
      projectId: 7,
    });
    expect(fake.socket.emit).toHaveBeenNthCalledWith(
      2,
      'subscribe',
      { projectId: 8 },
      expect.any(Function),
    );
    client.close();
  });

  it('dispatches live events of the subscribed project only', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.fire('annotation-event', annotationEvent());
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(events[0]).toMatchObject({ kind: 'annotation', id: 5 });

    fake.fire('annotation-event', annotationEvent({ projectId: 9, id: 6 }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    client.close();
  });

  it('listens on the backend event channels by default', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    // The backend emits on annotation-event / batch-event
    // (docs/realtime-events.md, PR #1090).
    fake.fire('annotation-event', annotationEvent());
    fake.fire('batch-event', {
      v: 1,
      id: 6,
      projectId: 7,
      batchId: 3,
      action: 'status-changed',
      status: 'done',
    });
    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(events[1]).toMatchObject({ kind: 'batch', batchId: 3 });
    // The previously assumed channel names receive nothing.
    fake.fire('annotation', annotationEvent({ id: 7 }));
    fake.fire('batch', { v: 1, projectId: 7, batchId: 3 });
    expect(onEvent).toHaveBeenCalledTimes(2);
    client.close();
  });

  it('honours a custom eventNames option', () => {
    const client = makeClient({ eventNames: ['custom-channel'] });
    client.subscribe(7);
    connect();
    fake.fire('custom-channel', annotationEvent());
    expect(onEvent).toHaveBeenCalledTimes(1);
    fake.fire('annotation-event', annotationEvent({ id: 6 }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    client.close();
  });

  it('skips events with an unsupported version, live too', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.fire('annotation-event', annotationEvent({ v: 99 }));
    expect(onEvent).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      'realtime: skipping event with unsupported version %s',
      99,
    );
    warn.mockRestore();
  });

  it('catches up on reconnect from the last seen event id, deletions included', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        events: [
          annotationEvent({ id: 6, action: 'deleted' }),
          annotationEvent({ id: 7, action: 'updated' }),
        ],
        next: null,
      }),
    });
    const client = makeClient();
    client.subscribe(7);
    connect();
    // Live event seen: id 5.
    fake.fire('annotation-event', annotationEvent({ id: 5 }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Reconnect: the missed events (6 deleted, 7 updated) are caught up.
    fake.fire('disconnect', 'transport close');
    connect();
    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledTimes(3));
    expect(fetchMock).toHaveBeenCalledWith(
      'http://backend.test:3000/realtime/events?projectId=7&since=5',
      { headers: { Authorization: 'Bearer tok-1' } },
    );
    expect(events.slice(1).map((e) => e.id)).toEqual([6, 7]);
    expect(events[1]).toMatchObject({ action: 'deleted' });
  });

  it('follows the next cursor of the catch-up answer', async () => {
    // The backend answer carries `next` (docs/realtime-events.md, PR #1090).
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [annotationEvent({ id: 6 })],
          next: 6,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [annotationEvent({ id: 7 })],
          next: null,
        }),
      });
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.fire('annotation-event', annotationEvent({ id: 5 }));
    fake.fire('disconnect', 'transport close');
    connect();
    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledTimes(3));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://backend.test:3000/realtime/events?projectId=7&since=6',
      expect.anything(),
    );
  });

  it('does not catch up on the first subscribe to a project', async () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the polling safety net in charge when catch-up fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.fire('annotation-event', annotationEvent({ id: 5 }));
    fake.fire('disconnect', 'transport close');
    connect();
    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        'realtime: catch-up failed for project %s: %s',
        7,
        'HTTP 500',
      ),
    );
    // Live events still flow after the failed catch-up.
    fake.fire('annotation-event', annotationEvent({ id: 8 }));
    expect(onEvent).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('catches up after a disconnect even when no event was seen before', async () => {
    fetchMock.mockResolvedValue(emptyCatchUp);
    makeClient().subscribe(7);
    connect({ ok: true, lastEventId: 41 });
    expect(fetchMock).not.toHaveBeenCalled();
    fake.fire('disconnect', 'transport close');
    connect({ ok: true, lastEventId: 43 });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://backend.test:3000/realtime/events?projectId=7&since=41',
      expect.anything(),
    );
  });

  it('waits for the subscribe acknowledgement before catching up', () => {
    fetchMock.mockResolvedValue(emptyCatchUp);
    makeClient().subscribe(7);
    connect();
    fake.fire('disconnect', 'transport close');
    connect(null);
    expect(fetchMock).not.toHaveBeenCalled();
    acknowledge({ ok: true, lastEventId: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not catch up when the subscription is refused', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    makeClient().subscribe(7);
    connect();
    fake.fire('disconnect', 'transport close');
    connect({ ok: false, error: 'forbidden' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      'realtime: subscription to project %s refused: %s',
      7,
      'forbidden',
    );
    warn.mockRestore();
  });

  it('resumes a failed catch-up from the gap, not from later live events', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    makeClient().subscribe(7);
    connect();
    fake.fire('annotation-event', annotationEvent({ id: 5 }));
    fake.fire('disconnect', 'transport close');
    connect();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    fake.fire('annotation-event', annotationEvent({ id: 20 }));
    expect(onEvent).toHaveBeenCalledTimes(2); // applied all the same

    fetchMock.mockResolvedValue(emptyCatchUp);
    fake.fire('disconnect', 'transport close');
    connect();
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('since=5');
    // Caught up this time: live events move the cursor again.
    await new Promise((resolve) => setTimeout(resolve, 10));
    fake.fire('annotation-event', annotationEvent({ id: 30 }));
    fake.fire('disconnect', 'transport close');
    connect();
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('since=30');
    warn.mockRestore();
  });

  it('retries a refused connection with a growing delay and the fresh token', () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const client = makeClient();
      client.subscribe(7);
      // A network error: socket.io retries by itself.
      fake.socket.active = true;
      fake.fire('connect_error', new Error('xhr poll error'));
      vi.advanceTimersByTime(REFUSED_RETRY_MAX_MS);
      expect(fake.socket.connect).not.toHaveBeenCalled();

      fake.socket.active = false;
      fake.fire('connect_error', new Error('unauthorized'));
      token = 'tok-2';
      vi.advanceTimersByTime(REFUSED_RETRY_MS);
      expect(fake.socket.connect).toHaveBeenCalledTimes(1);
      expect(fake.socket.auth).toEqual({ token: 'tok-2' });

      fake.fire('connect_error', new Error('unauthorized'));
      vi.advanceTimersByTime(REFUSED_RETRY_MS);
      expect(fake.socket.connect).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(REFUSED_RETRY_MS);
      expect(fake.socket.connect).toHaveBeenCalledTimes(2);

      // Nothing is left running after close.
      fake.fire('connect_error', new Error('unauthorized'));
      client.close();
      vi.advanceTimersByTime(REFUSED_RETRY_MAX_MS);
      expect(fake.socket.connect).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('re-handshakes when the JWT is renewed, and drops the socket when it clears', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();

    token = 'tok-2';
    tokenListener?.('tok-2');
    expect(fake.socket.auth).toEqual({ token: 'tok-2' });
    expect(fake.socket.disconnect).toHaveBeenCalled();
    expect(fake.socket.connect).toHaveBeenCalled();

    // Same token again: no useless re-handshake.
    fake.socket.disconnect.mockClear();
    tokenListener?.('tok-2');
    expect(fake.socket.disconnect).not.toHaveBeenCalled();

    token = null;
    tokenListener?.(null);
    expect(fake.socket.disconnect).toHaveBeenCalled();
    expect(fake.socket.connect).toHaveBeenCalledTimes(1);
    client.close();
  });

  it('reconnects with the freshest token after a server-initiated disconnect', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    token = 'tok-9'; // renewed meanwhile, e.g. in another tab
    fake.fire('disconnect', 'io server disconnect');
    expect(fake.socket.auth).toEqual({ token: 'tok-9' });
    expect(fake.socket.connect).toHaveBeenCalled();
    client.close();
  });

  it('re-reads the token on every reconnect attempt', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    token = 'tok-3';
    fake.fireManager('reconnect_attempt');
    expect(fake.socket.auth).toEqual({ token: 'tok-3' });
    token = null;
    fake.fireManager('reconnect_attempt');
    expect(fake.socket.disconnect).toHaveBeenCalled();
    client.close();
  });

  it('uses the stored token and its changes by default', () => {
    storage.setToken('stored-tok');
    const client = createRealtimeClient({
      backendUrl: 'http://backend.test:3000',
      onEvent,
    });
    clients.push(client);
    client.subscribe(7);
    expect(io).toHaveBeenCalledWith('ws://backend.test:3000', {
      auth: { token: 'stored-tok' },
    });
    storage.setToken('stored-tok-2');
    expect(fake.socket.auth).toEqual({ token: 'stored-tok-2' });
    client.close();
  });

  it('ignores everything after close', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    client.close();
    expect(fake.socket.disconnect).toHaveBeenCalled();
    fake.fire('annotation-event', annotationEvent({ id: 6 }));
    expect(onEvent).not.toHaveBeenCalled();
    expect(client.isConnected()).toBe(false);
  });
});
