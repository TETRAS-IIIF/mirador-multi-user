import { io, type Socket } from 'socket.io-client';
import storage, { onTokenChange } from '../../utils/storage.ts';

/**
 * Realtime client for MMU collaboration (phase 1, frontend of the design in
 * root_repo_claude#44, option B). It keeps a socket.io connection to the
 * backend gateway (issue #1081), subscribed to the current project, and
 * hands every event to `onEvent`:
 *
 * - the JWT of `utils/storage.ts` goes in the handshake `auth` payload;
 * - the socket URL derives from `VITE_BACKEND_URL` (http→ws, https→wss);
 * - the project is (re-)subscribed on every connect and on project change;
 * - on reconnect, missed events are caught up through
 *   `GET /realtime/events?projectId=&since=<lastEventId>`, following the
 *   pagination cursor, and applied through the same `onEvent` path;
 * - a renewed JWT re-handshakes the socket; a server-initiated disconnect
 *   reconnects with the freshest token; no socket stays alive without one;
 * - the event contract is versioned (`v`) and additive only: unknown fields
 *   are ignored, events with an unsupported `v` are skipped and logged.
 *
 * The contract is the backend one (docs/realtime-events.md, PR #1090):
 * socket channels `annotation-event` and `batch-event` (configurable via
 * `eventNames`), handshake auth field `token`, client messages
 * `subscribe { projectId }` / `unsubscribe { projectId }`, catch-up answer
 * `{ events: [...], next: <id> | null }` where each event carries its
 * event-log `id`.
 */

/** Event contract version this client understands. */
export const SUPPORTED_EVENT_VERSION = 1;

/** Socket channels the gateway emits events on (docs/realtime-events.md). */
export const REALTIME_EVENT_NAMES = ['annotation-event', 'batch-event'] as const;

export type EventAuthor = { id: number; name: string };

export type AnnotationRealtimeEvent = {
  kind: 'annotation';
  /** Event-log id, when the backend includes it (drives catch-up). */
  id?: number;
  v: number;
  projectId: number;
  annotationPageId: string;
  annotationId?: string;
  action: string;
  version?: unknown;
  /** 'human' | 'ai'; absent means human. */
  origin?: string;
  batchId?: number | null;
  model?: string | null;
  by?: EventAuthor;
  content?: unknown;
};

export type BatchRealtimeEvent = {
  kind: 'batch';
  id?: number;
  v: number;
  projectId: number;
  batchId: number;
  action: string;
  status?: string;
  counts?: unknown;
  by?: EventAuthor;
};

export type RealtimeEvent = AnnotationRealtimeEvent | BatchRealtimeEvent;

/** One catch-up answer page: the events after `since`, plus the next cursor. */
export type CatchUpPage = {
  events: unknown[];
  nextCursor: number | null;
};
const asNumber = (value: unknown): number | null => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : NaN;
  return Number.isFinite(n) ? n : null;
};

const asAuthor = (value: unknown): EventAuthor | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const id = asNumber(record.id);
  if (id === null) return undefined;
  return { id, name: typeof record.name === 'string' ? record.name : '' };
};

/**
 * Reads one event of the versioned contract. Unknown fields are ignored
 * (the contract is additive only). Events whose `v` is not supported, and
 * payloads matching no known event shape, are skipped and logged.
 */
export function parseRealtimeEvent(raw: unknown): RealtimeEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (e.v !== SUPPORTED_EVENT_VERSION) {
    console.warn('realtime: skipping event with unsupported version %s', e.v);
    return null;
  }
  const projectId = asNumber(e.projectId);
  if (projectId === null) {
    console.warn('realtime: skipping event without a project id');
    return null;
  }
  const common = {
    id: asNumber(e.id) ?? undefined,
    v: SUPPORTED_EVENT_VERSION,
    projectId,
    by: asAuthor(e.by),
  };
  // Annotation events carry annotationPageId (and may also carry batchId).
  if (typeof e.annotationPageId === 'string') {
    return {
      ...common,
      kind: 'annotation',
      annotationPageId: e.annotationPageId,
      annotationId:
        typeof e.annotationId === 'string' ? e.annotationId : undefined,
      action: typeof e.action === 'string' ? e.action : '',
      version: e.version,
      origin: typeof e.origin === 'string' ? e.origin : undefined,
      batchId: asNumber(e.batchId),
      model: typeof e.model === 'string' ? e.model : null,
      content: e.content,
    };
  }
  const batchId = asNumber(e.batchId);
  if (batchId !== null) {
    return {
      ...common,
      kind: 'batch',
      batchId,
      action: typeof e.action === 'string' ? e.action : '',
      status: typeof e.status === 'string' ? e.status : undefined,
      counts: e.counts,
    };
  }
  console.warn('realtime: skipping event with an unknown shape');
  return null;
}

/**
 * Shape of one catch-up answer: `{ events: [...], next: <id> | null }`
 * (docs/realtime-events.md, PR #1090) — `next` is the id of the last
 * returned entry when more pages exist, null when the log is exhausted.
 * `nextCursor` / `cursor` and a bare array are tolerated too.
 */
export function parseCatchUpPage(body: unknown): CatchUpPage {
  if (Array.isArray(body)) return { events: body, nextCursor: null };
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    const events = Array.isArray(record.events)
      ? record.events
      : Array.isArray(record.items)
        ? record.items
        : [];
    const raw = record.next ?? record.nextCursor ?? record.cursor;
    return {
      events,
      nextCursor: raw === null || raw === undefined ? null : asNumber(raw),
    };
  }
  return { events: [], nextCursor: null };
}

/** Websocket URL of the backend, derived from VITE_BACKEND_URL. */
export function realtimeUrl(backendUrl: string): string {
  return backendUrl.replace(
    /^http(s)?:\/\//,
    (_match, secure: string | undefined) => (secure ? 'wss://' : 'ws://'),
  );
}

export type RealtimeClientOptions = {
  /** REST base URL of the backend; defaults to VITE_BACKEND_URL. */
  backendUrl?: string;
  /** JWT provider; defaults to the stored token. */
  getToken?: () => string | null;
  /** Token-change subscription; defaults to the storage one. */
  onTokenChange?: (listener: (token: string | null) => void) => () => void;
  /** Applied events, live and caught up, for the subscribed project. */
  onEvent?: (event: RealtimeEvent) => void;
  onConnectionChange?: (connected: boolean) => void;
  /** Socket channels to listen on. */
  eventNames?: readonly string[];
};

export type RealtimeClient = {
  /** Subscribes to a project, connecting if needed; re-subscribes on change. */
  subscribe: (projectId: number) => void;
  isConnected: () => boolean;
  close: () => void;
};

/** Upper bound of catch-up pages followed on one reconnect. */
const MAX_CATCH_UP_PAGES = 50;

export function createRealtimeClient(
  options: RealtimeClientOptions = {},
): RealtimeClient {
  const backendUrl =
    options.backendUrl ??
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ??
    '';
  const getToken = options.getToken ?? (() => storage.getToken());
  const watchToken = options.onTokenChange ?? onTokenChange;
  const eventNames = options.eventNames ?? REALTIME_EVENT_NAMES;
  const onEvent = options.onEvent ?? (() => {});
  const onConnectionChange = options.onConnectionChange ?? (() => {});

  let socket: Socket | null = null;
  let currentProjectId: number | null = null;
  let connected = false;
  let closed = false;
  let usedToken: string | null = null;
  const socketCleanups: (() => void)[] = [];
  /** Last event-log id seen per project, for catch-up on reconnect. */
  const lastSeen = new Map<number, number>();

  const remember = (projectId: number, id: number) => {
    lastSeen.set(projectId, Math.max(lastSeen.get(projectId) ?? 0, id));
  };

  const setConnected = (value: boolean) => {
    if (connected === value) return;
    connected = value;
    onConnectionChange(value);
  };

  /** Parses one raw payload, tracks its log id, dispatches if it is ours. */
  const handleRaw = (raw: unknown) => {
    if (closed) return;
    const event = parseRealtimeEvent(raw);
    if (!event) return;
    // Another project's event (a stale room): neither applied nor tracked,
    // so a later catch-up never skips events that were not applied.
    if (event.projectId !== currentProjectId) return;
    if (event.id !== undefined) remember(event.projectId, event.id);
    onEvent(event);
  };

  /**
   * Catch-up on reconnect: `GET /realtime/events?projectId=&since=`,
   * following the pagination cursor. Missed events — deletions included,
   * thanks to the tombstone events — go through the same `onEvent` path as
   * live ones. Failures leave the polling safety net in charge.
   */
  const catchUp = async (projectId: number, since: number) => {
    let cursor: number | null = since;
    for (
      let page = 0;
      cursor !== null && page < MAX_CATCH_UP_PAGES && !closed;
      page += 1
    ) {
      try {
        const response = await fetch(
          `${backendUrl}/realtime/events?projectId=${projectId}&since=${cursor}`,
          { headers: { Authorization: `Bearer ${getToken() ?? ''}` } },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { events, nextCursor } = parseCatchUpPage(
          (await response.json()) as unknown,
        );
        for (const raw of events) {
          if (closed) return;
          // Switched to another project mid-catch-up: stop, and track
          // nothing, so a later catch-up never skips unapplied events.
          if (projectId !== currentProjectId) return;
          const event = parseRealtimeEvent(raw);
          if (!event) continue;
          if (event.id !== undefined) remember(projectId, event.id);
          if (event.projectId === projectId) onEvent(event);
        }
        // A cursor that does not advance would loop forever.
        if (nextCursor !== null && nextCursor > cursor) {
          remember(projectId, nextCursor);
          cursor = nextCursor;
        } else {
          cursor = null;
        }
      } catch (error) {
        console.warn(
          'realtime: catch-up failed for project %s: %s',
          projectId,
          error instanceof Error ? error.message : String(error),
        );
        cursor = null;
      }
    }
  };

  const ensureSocket = () => {
    if (closed || socket) return;
    const token = getToken();
    // Without a token the handshake would be refused: wait for one.
    if (!token || !backendUrl) return;
    usedToken = token;
    const next: Socket = io(realtimeUrl(backendUrl), { auth: { token } });
    socket = next;

    next.on('connect', () => {
      if (closed) return;
      setConnected(true);
      const projectId = currentProjectId;
      if (projectId === null) return;
      next.emit('subscribe', { projectId });
      const since = lastSeen.get(projectId);
      // First subscribe to a project: the viewer just loaded its pages, so
      // nothing is missed. Catch up only where events were seen before.
      if (since !== undefined) void catchUp(projectId, since);
    });

    next.on('disconnect', (reason) => {
      setConnected(false);
      // Server-initiated drop (revocation, re-validation): socket.io does
      // not reconnect by itself — reconnect with the freshest token.
      if (!closed && reason === 'io server disconnect') {
        const fresh = getToken();
        if (fresh) {
          usedToken = fresh;
          next.auth = { token: fresh };
          next.connect();
        }
      }
    });

    next.on('connect_error', (error) => {
      console.warn(
        'realtime: connection error: %s',
        error instanceof Error ? error.message : String(error),
      );
    });

    // Every reconnect attempt re-reads the token: never handshake on an
    // expired one.
    const onReconnectAttempt = () => {
      const fresh = getToken();
      if (fresh) {
        usedToken = fresh;
        next.auth = { token: fresh };
      } else if (!closed) {
        next.disconnect();
      }
    };
    next.io.on('reconnect_attempt', onReconnectAttempt);

    for (const name of eventNames) next.on(name, handleRaw);

    socketCleanups.push(() => {
      for (const name of eventNames) next.off(name, handleRaw);
      next.io.off('reconnect_attempt', onReconnectAttempt);
      next.removeAllListeners();
      next.disconnect();
    });
  };

  // A renewed JWT re-handshakes the socket; a cleared one drops it.
  const unsubscribeToken = watchToken((token) => {
    if (closed) return;
    if (!token) {
      usedToken = null;
      socket?.disconnect();
      return;
    }
    if (token === usedToken) return;
    if (!socket) {
      if (currentProjectId !== null) ensureSocket();
      return;
    }
    usedToken = token;
    socket.auth = { token };
    socket.disconnect();
    socket.connect();
  });

  return {
    subscribe(projectId: number) {
      if (closed) return;
      const previousProjectId = currentProjectId;
      const changed = previousProjectId !== projectId;
      currentProjectId = projectId;
      if (!socket) {
        ensureSocket();
        return; // the connect handler subscribes
      }
      if (!socket.connected || !changed) return;
      // Leave the previous room before joining the new one (the backend
      // supports `unsubscribe`; without it the old room would stay joined
      // and its events would keep arriving, filtered out client-side).
      if (previousProjectId !== null) {
        socket.emit('unsubscribe', { projectId: previousProjectId });
      }
      socket.emit('subscribe', { projectId });
      const since = lastSeen.get(projectId);
      if (since !== undefined) void catchUp(projectId, since);
    },
    isConnected: () => connected,
    close() {
      if (closed) return;
      closed = true;
      unsubscribeToken();
      socketCleanups.forEach((cleanup) => cleanup());
      socketCleanups.length = 0;
      socket = null;
      currentProjectId = null;
      setConnected(false);
    },
  };
}
