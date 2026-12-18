import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('socket.io-client', () => ({ io: vi.fn() }));

import { io } from 'socket.io-client';
import {
  createRealtimeClient,
  parseRealtimeEvent,
  realtimeUrl,
  type RealtimeClient,
  type RealtimeEvent,
} from './realtimeClient.ts';

type Handler = (...args: unknown[]) => void;

/** A fake socket.io socket: handlers fire only when the test says so. */
function makeFakeSocket() {
  const handlers = new Map<string, Set<Handler>>();
  const add = (map: Map<string, Set<Handler>>, event: string, cb: Handler) => {
    if (!map.has(event)) map.set(event, new Set());
    map.get(event)!.add(cb);
  };
  const fire = (map: Map<string, Set<Handler>>, event: string, ...args: unknown[]) => {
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
      on: vi.fn(() => socket.io),
      off: vi.fn(() => socket.io),
    },
  };
  return {
    socket,
    fire: (event: string, ...args: unknown[]) => fire(handlers, event, ...args),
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
      parseRealtimeEvent(annotationEvent({ batchId: 3, origin: 'ai' })),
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

describe('realtime client', () => {
  let fake: ReturnType<typeof makeFakeSocket>;
  let token: string | null;
  let onEvent: (event: RealtimeEvent) => void;
  let events: RealtimeEvent[];
  let clients: RealtimeClient[];

  const makeClient = (overrides: Record<string, unknown> = {}) => {
    const client = createRealtimeClient({
      backendUrl: 'http://backend.test:3000',
      getToken: () => token,
      onEvent: (event: RealtimeEvent) => {
        events.push(event);
        onEvent(event);
      },
      ...overrides,
    });
    clients.push(client);
    return client;
  };

  const connect = () => {
    fake.socket.connected = true;
    fake.fire('connect');
  };

  beforeEach(() => {
    fake = makeFakeSocket();
    vi.mocked(io).mockImplementation(() => fake.socket);
    token = 'tok-1';
    events = [];
    onEvent = vi.fn();
    clients = [];
  });

  afterEach(() => {
    clients.forEach((client) => client.close());
    vi.clearAllMocks();
  });

  it('hands the JWT in the handshake auth payload, on the ws URL', () => {
    const client = makeClient();
    client.subscribe(7);
    expect(io).toHaveBeenCalledWith('ws://backend.test:3000', {
      auth: { token: 'tok-1' },
    });
    connect();
    expect(fake.socket.emit).toHaveBeenCalledWith('subscribe', {
      projectId: 7,
    });
    expect(client.isConnected()).toBe(true);
  });

  it('does not connect without a token', () => {
    token = null;
    const client = makeClient();
    client.subscribe(7);
    expect(io).not.toHaveBeenCalled();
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
    expect(fake.socket.emit).toHaveBeenLastCalledWith('subscribe', {
      projectId: 8,
    });
  });

  it('dispatches live events of the subscribed project only', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.fire('annotation', annotationEvent());
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(events[0]).toMatchObject({ kind: 'annotation', id: 5 });

    fake.fire('annotation', annotationEvent({ projectId: 9, id: 6 }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    client.close();
  });

  it('skips events with an unsupported version, live too', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = makeClient();
    client.subscribe(7);
    connect();
    fake.fire('annotation', annotationEvent({ v: 99 }));
    expect(onEvent).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      'realtime: skipping event with unsupported version %s',
      99,
    );
    warn.mockRestore();
  });

  it('ignores everything after close', () => {
    const client = makeClient();
    client.subscribe(7);
    connect();
    client.close();
    expect(fake.socket.disconnect).toHaveBeenCalled();
    fake.fire('annotation', annotationEvent({ id: 6 }));
    expect(onEvent).not.toHaveBeenCalled();
    expect(client.isConnected()).toBe(false);
  });
});
