import { io, type Socket } from 'socket.io-client';
import storage from '../../utils/storage.ts';

/**
 * Realtime client for MMU collaboration (phase 1, frontend of the design in
 * root_repo_claude#44, option B). It keeps a socket.io connection to the
 * backend gateway (issue #1081), subscribed to the current project, and
 * hands every event to `onEvent`:
 *
 * - the JWT of `utils/storage.ts` goes in the handshake `auth` payload;
 * - the socket URL derives from `VITE_BACKEND_URL` (http→ws, https→wss);
 * - the project is (re-)subscribed on every connect and on project change;
 * - the event contract is versioned (`v`) and additive only: unknown fields
 *   are ignored, events with an unsupported `v` are skipped and logged.
 *
 * Alignment points with the backend gateway (issue #1081), assumed here:
 * socket channels `annotation` and `batch` (configurable via `eventNames`),
 * handshake auth field `token`, client message `subscribe { projectId }`.
 */

/** Event contract version this client understands. */
export const SUPPORTED_EVENT_VERSION = 1;

/** Socket channels the gateway emits events on. */
export const REALTIME_EVENT_NAMES = ['annotation', 'batch'] as const;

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
  /** Applied events for the subscribed project. */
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

export function createRealtimeClient(
  options: RealtimeClientOptions = {},
): RealtimeClient {
  const backendUrl =
    options.backendUrl ??
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ??
    '';
  const getToken = options.getToken ?? (() => storage.getToken());
  const eventNames = options.eventNames ?? REALTIME_EVENT_NAMES;
  const onEvent = options.onEvent ?? (() => {});
  const onConnectionChange = options.onConnectionChange ?? (() => {});

  let socket: Socket | null = null;
  let currentProjectId: number | null = null;
  let connected = false;
  let closed = false;
  const socketCleanups: (() => void)[] = [];

  const setConnected = (value: boolean) => {
    if (connected === value) return;
    connected = value;
    onConnectionChange(value);
  };

  /** Parses one raw payload and dispatches it if it is for our project. */
  const handleRaw = (raw: unknown) => {
    if (closed) return;
    const event = parseRealtimeEvent(raw);
    if (!event) return;
    // Another project's event (a stale room): not applied.
    if (event.projectId !== currentProjectId) return;
    onEvent(event);
  };

  const ensureSocket = () => {
    if (closed || socket) return;
    const token = getToken();
    // Without a token the handshake would be refused: wait for one.
    if (!token || !backendUrl) return;
    const next: Socket = io(realtimeUrl(backendUrl), { auth: { token } });
    socket = next;

    next.on('connect', () => {
      if (closed) return;
      setConnected(true);
      const projectId = currentProjectId;
      if (projectId === null) return;
      next.emit('subscribe', { projectId });
    });

    next.on('disconnect', () => setConnected(false));

    next.on('connect_error', (error) => {
      console.warn(
        'realtime: connection error: %s',
        error instanceof Error ? error.message : String(error),
      );
    });

    for (const name of eventNames) next.on(name, handleRaw);

    socketCleanups.push(() => {
      for (const name of eventNames) next.off(name, handleRaw);
      next.removeAllListeners();
      next.disconnect();
    });
  };

  return {
    subscribe(projectId: number) {
      if (closed) return;
      const changed = currentProjectId !== projectId;
      currentProjectId = projectId;
      if (!socket) {
        ensureSocket();
        return; // the connect handler subscribes
      }
      if (!socket.connected || !changed) return;
      socket.emit('subscribe', { projectId });
    },
    isConnected: () => connected,
    close() {
      if (closed) return;
      closed = true;
      socketCleanups.forEach((cleanup) => cleanup());
      socketCleanups.length = 0;
      socket = null;
      currentProjectId = null;
      setConnected(false);
    },
  };
}
