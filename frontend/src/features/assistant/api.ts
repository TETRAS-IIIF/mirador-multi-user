import storage from '../../utils/storage.ts';
import { HttpError } from '../../utils/errorMessage.ts';
import { createSseParser } from './sse.ts';
import type { Mention } from './mentions.ts';

/** URL of the assistant stack. Empty: the assistant is not deployed. */
export const ASSISTANT_URL: string = (
  import.meta.env.VITE_ASSISTANT_URL ?? ''
).replace(/\/+$/, '');

export const isAssistantEnabled = () => ASSISTANT_URL !== '';

export type Region = { x: number; y: number; w: number; h: number };

/** MMU pages outside a project, where the assistant is docked. */
export type AssistantPage =
  | 'projects'
  | 'manifests'
  | 'media'
  | 'groups'
  | 'annotations'
  | 'settings'
  | 'admin';

/**
 * The conversation outside projects (Manifests page and the other pages):
 * the assistant keeps it under this project id.
 */
export const OUTSIDE_PROJECTS = 0;

export type ChatContext = {
  /** The open project; absent outside a project. */
  projectId?: number;
  /** Where the user is: the manifest form, or another page outside a project. */
  page?: 'project' | 'manifest-create' | 'manifest-edit' | AssistantPage;
  /** Manifests page: the manifest being edited. */
  mmuManifestId?: number;
  manifestId?: string;
  canvasId?: string;
  region?: Region;
  annotationId?: string;
  language?: string;
};

/** One field of a manifest save (mmu-agents-backend). */
export type FieldChange = {
  field: string;
  before: string | null;
  after: string | null;
};

/** Whose API key pays for an answer: the instance's, or the user's own. */
export type KeySource = 'instance' | 'user';

/** Events streamed by the assistant (mmu-agents-backend src/assistant/events.ts). */
export type AssistantEvent =
  | {
      type: 'run';
      runId: string;
      conversationId: number;
      model: string;
      /** Whose API key pays (newer assistants). */
      keySource?: KeySource;
    }
  | { type: 'text'; delta: string }
  | {
      type: 'step';
      id: string;
      label: string;
      status: 'running' | 'done' | 'error';
      detail?: string;
    }
  | {
      type: 'draft';
      annotationId: string;
      annotationPageId: string;
      canvasId: string;
      batchId: number | null;
      annotation: Record<string, unknown>;
      cropUrl: string | null;
    }
  | {
      type: 'viewer';
      callId: string;
      /** Viewer actions, or page actions (navigate, filters, show a control). */
      action:
        | 'open_canvas'
        | 'zoom_to'
        | 'highlight'
        | 'add_manifest'
        | 'navigate'
        | 'set_page_filters'
        | 'show_control';
      args: Record<string, unknown>;
    }
  | {
      type: 'confirm';
      callId: string;
      message: string;
      estimate: { drafts: number; costUsd: number };
      /** What a manifest save will write; `after: null` = removed. */
      changes?: FieldChange[];
    }
  /** The assistant saved a manifest after the user approved it. */
  | { type: 'manifest_saved'; mmuManifestId: number; changes: FieldChange[] }
  | {
      type: 'manifest_diff';
      manifestId: string | null;
      /** MMU id of the manifest, when it is one of the user's (newer stacks). */
      mmuManifestId?: number | null;
      fields: { field: string; current: unknown; suggested: unknown }[];
      canvases: { canvasId: string; label?: string; position?: number }[];
      /** New canvases from the user's media; several layers: a IIIF Choice. */
      newCanvases?: {
        label: string;
        layers: {
          mediaId: number;
          label: string | null;
          url: string;
          thumbnailUrl: string | null;
          mediaType: 'image' | 'video' | 'audio' | 'other';
        }[];
      }[];
      thumbnail?: { mediaId: number; url: string } | null;
    }
  /**
   * The assistant's publish plan (`propose_publish`): nothing was written,
   * the user publishes the `publish` drafts with their own click.
   */
  | {
      type: 'publish_plan';
      projectId: number;
      batchId: number | null;
      summary: string;
      publish: { id: string; label: string }[];
      keep: { id: string; label: string; reason: string }[];
    }
  /** Points at a control (`data-assistant-target`); no answer expected. */
  | { type: 'highlight'; target: string; message?: string }
  | { type: 'suggestions'; actions: string[] }
  | {
      type: 'progress';
      done: number;
      total: number;
      canvasId?: string;
      label?: string;
    }
  | {
      type: 'usage';
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      costUsd: number;
    }
  | { type: 'error'; code: string; message: string }
  /** Web pages the answer cited, once at the end of the run. */
  | {
      type: 'citations';
      citations: { url: string; title?: string | null }[];
    }
  | { type: 'done'; stopReason: string };

const headers = (json = true): Record<string, string> => ({
  Authorization: `Bearer ${storage.getToken()}`,
  ...(json ? { 'Content-Type': 'application/json' } : {}),
});

const post = async (path: string, body: unknown) => {
  const response = await fetch(`${ASSISTANT_URL}${path}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new HttpError(response.status, `${path} failed (${response.status})`);
  return response.json();
};

/** Reads an SSE response, calling `onEvent` for each event. */
async function readEvents(
  response: Response,
  onEvent: (event: AssistantEvent) => void,
) {
  if (!response.ok || !response.body) {
    throw new HttpError(
      response.status,
      `The assistant answered ${response.status}`,
    );
  }
  const parse = createSseParser((data) => onEvent(data as AssistantEvent));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parse(decoder.decode(value, { stream: true }));
  }
}

/** Sends a message and calls `onEvent` for each streamed event. */
export async function streamChat(
  body: {
    message: string;
    mode?: 'careful' | 'quick';
    /** A model id from getModels(); overrides `mode`. */
    model?: string;
    /** The conversation to continue; absent: the user's current one. */
    conversationId?: number;
    context: ChatContext;
    /** Elements picked with @; the assistant checks each one. */
    mentions?: Mention[];
  },
  onEvent: (event: AssistantEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${ASSISTANT_URL}/assistant/chat`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
    signal,
  });
  await readEvents(response, onEvent);
}

/** A running or recently finished answer or job (GET /assistant/runs). */
export type RunSummary = {
  runId: string;
  kind: 'chat' | 'job';
  title: string;
  startedAt: string;
  finished: boolean;
  stopReason: string | null;
  events: number;
  progress: Extract<AssistantEvent, { type: 'progress' }> | null;
};

export async function listRuns(projectId: number): Promise<RunSummary[]> {
  const response = await fetch(
    `${ASSISTANT_URL}/assistant/runs?projectId=${projectId}`,
    { headers: headers(false) },
  );
  if (!response.ok) return [];
  const body = await response.json();
  return Array.isArray(body?.runs) ? body.runs : [];
}

/** Follows a run: its events from index `from`, then live until it ends. */
export async function followRun(
  runId: string,
  from: number,
  onEvent: (event: AssistantEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(
    `${ASSISTANT_URL}/assistant/runs/${runId}/events?from=${from}`,
    { headers: headers(false), signal },
  );
  await readEvents(response, onEvent);
}

/** A background job: the same instructions on canvases of a manifest. */
export type JobRequest = {
  projectId: number;
  manifestId: string;
  canvasIds?: string[];
  instructions: string;
  model?: string;
  language?: string;
  /** The job's name; the manifest label when absent. */
  title?: string;
};

export type JobEstimate = {
  model: string;
  manifestLabel: string;
  canvases: { id: string; label: string }[];
  perCanvasUsd: number;
  costUsd: number;
};

/** Error with the assistant's message (e.g. "Manifest … is not in this project"). */
export class AssistantRequestError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
  }
}

const sendJson = async <T>(
  method: 'POST' | 'PUT' | 'PATCH',
  path: string,
  body: unknown,
): Promise<T> => {
  const response = await fetch(`${ASSISTANT_URL}${path}`, {
    method,
    headers: headers(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    const message = Array.isArray(detail?.message)
      ? detail.message.join(', ')
      : (detail?.message ?? `${path} failed (${response.status})`);
    throw new AssistantRequestError(message, response.status);
  }
  return response.json();
};

const postJson = <T>(path: string, body: unknown) =>
  sendJson<T>('POST', path, body);

export const estimateJob = (body: JobRequest) =>
  postJson<JobEstimate>('/assistant/jobs/estimate', body);

export const startJob = (body: JobRequest) =>
  postJson<{ runId: string }>('/assistant/jobs', body);

/** Renames a job; the agents backend renames its batch too. */
export const renameRun = (runId: string, title: string) =>
  sendJson<{ runId: string; title: string }>(
    'PATCH',
    `/assistant/runs/${runId}`,
    { title },
  );

export const stopRun = (runId: string) =>
  post(`/assistant/runs/${runId}/stop`, {});

export const addNote = (runId: string, text: string) =>
  post(`/assistant/runs/${runId}/message`, { text });

export const answerViewer = (runId: string, callId: string, result: unknown) =>
  post(`/assistant/runs/${runId}/viewer`, { callId, result });

export const answerConfirm = (
  runId: string,
  callId: string,
  approved: boolean,
) => post(`/assistant/runs/${runId}/confirm`, { callId, approved });

/** A conversation as the chat shows it: the user's and the assistant's text. */
export type ConversationTranscript = {
  /** Null: the user has no current conversation yet. */
  conversationId: number | null;
  title: string | null;
  /** The last project the user chatted in, if any. */
  projectId?: number | null;
  projectTitle?: string | null;
  messages: { role: 'user' | 'assistant'; text: string }[];
};

/** One entry of the history menu. */
export type ConversationSummary = {
  id: number;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  projectId: number | null;
  projectTitle: string | null;
};

const EMPTY_TRANSCRIPT: ConversationTranscript = {
  conversationId: null,
  title: null,
  messages: [],
};

const send = async <T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> => {
  const response = await fetch(`${ASSISTANT_URL}${path}`, {
    method,
    headers: headers(body !== undefined),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new HttpError(response.status, `${path} failed (${response.status})`);
  return response.json();
};

/**
 * The user's current conversation: the one the dock continues on every page
 * and in every project (empty if none, or if the assistant is unreachable).
 */
export const getCurrentConversation = () =>
  send<ConversationTranscript>('GET', '/assistant/conversations/current').catch(
    () => EMPTY_TRANSCRIPT,
  );

/** "New chat": a new conversation becomes the current one. */
export const newConversation = () =>
  send<ConversationTranscript>('POST', '/assistant/conversations', {});

/** Reopens one of the user's conversations: the next messages continue it. */
export const openConversation = (conversationId: number) =>
  send<ConversationTranscript>('PUT', '/assistant/conversations/current', {
    conversationId,
  });

/** The user's conversations, newest first. */
export const listConversations = (limit = 20, offset = 0) =>
  send<{
    conversations: ConversationSummary[];
    total: number;
    currentId: number | null;
  }>('GET', `/assistant/conversations?limit=${limit}&offset=${offset}`);

export const renameConversation = (conversationId: number, title: string) =>
  send<ConversationSummary>(
    'PATCH',
    `/assistant/conversations/${conversationId}`,
    { title },
  );

export const deleteConversation = (conversationId: number) =>
  send<{ deleted: boolean }>(
    'DELETE',
    `/assistant/conversations/${conversationId}`,
  );

/** The user's own usage this month (GET /assistant/usage). */
export type UsageStatus = {
  tokensThisMonth: number;
  requestsToday: number;
  costThisMonthUsd: number;
  limits: { tokensPerMonth: number; requestsPerDay: number };
  /** Paid with the user's own keys, outside the figures above (newer assistants). */
  ownKey?: { tokensThisMonth: number; costThisMonthUsd: number };
  blockedReason: string | null;
  /** AI credit of the user's plan, in dollars; null without plans. */
  credit?: {
    monthUsd: number;
    usedUsd: number;
    leftUsd: number;
    renewsAt: string;
  } | null;
  /** The plan includes background jobs; absent: older assistant. */
  batchAllowed?: boolean;
};

export async function getMyUsage(): Promise<UsageStatus | null> {
  const response = await fetch(`${ASSISTANT_URL}/assistant/usage`, {
    headers: headers(false),
  });
  return response.ok ? response.json() : null;
}

export type UsageTotals = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  tokens: number;
  costUsd: number;
  answers: number;
  apiCalls: number;
  cacheHitRate: number;
  /** Part of `costUsd` paid with users' own keys (newer assistants). */
  ownKeyCostUsd?: number;
};

/** Instance-wide usage, MMU admins only (GET /assistant/admin/usage). */
export type UsageSummary = {
  from: string;
  to: string;
  totals: UsageTotals;
  byDay: (UsageTotals & {
    day: string;
    costByModel: Record<string, number>;
  })[];
  byModel: (UsageTotals & { model: string })[];
  byUser: (UsageTotals & { userId: number; userName: string | null })[];
  byProject: (UsageTotals & {
    projectId: number;
    projectTitle: string | null;
  })[];
};

export async function getUsageSummary(
  from: string,
  to: string,
): Promise<UsageSummary> {
  const query = new URLSearchParams({ from, to });
  const response = await fetch(
    `${ASSISTANT_URL}/assistant/admin/usage?${query}`,
    { headers: headers(false) },
  );
  if (!response.ok) {
    throw new Error(`/assistant/admin/usage failed (${response.status})`);
  }
  return response.json();
}

/** A model the user may pick (GET /assistant/models). */
export type AssistantModel = {
  id: string;
  label: string;
  /** Relative cost, 1 ($) to 3 ($$$). */
  costTier: 1 | 2 | 3;
  /** Newer assistants. */
  provider?: string;
  providerLabel?: string;
  keySource?: KeySource;
};

/** The user's own API keys (GET /assistant/keys): never the keys themselves. */
export type ProviderKeys = {
  /** This instance takes users' keys. */
  enabled: boolean;
  /** The user's plan includes it. */
  allowed: boolean;
  providers: {
    id: string;
    label: string;
    key: { last4: string; updatedAt: string } | null;
  }[];
};

/** Fired after a key was saved or removed: the models on offer may change. */
export const PROVIDER_KEYS_CHANGED = 'mmu-provider-keys-changed';
const keysChanged = () =>
  window.dispatchEvent(new Event(PROVIDER_KEYS_CHANGED));

/** Null when the assistant is older and has no user keys. */
export const getProviderKeys = (): Promise<ProviderKeys | null> =>
  send<ProviderKeys>('GET', '/assistant/keys').catch((error) => {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  });

export const saveProviderKey = async (provider: string, key: string) => {
  await sendJson('PUT', `/assistant/keys/${provider}`, { key });
  keysChanged();
};

export const removeProviderKey = async (provider: string) => {
  await send('DELETE', `/assistant/keys/${provider}`);
  keysChanged();
};

/** Every key of the user, before their account is deleted. */
export const removeAllProviderKeys = () =>
  send<{ deleted: boolean }>('DELETE', '/assistant/keys');

export async function getModels(): Promise<{
  default: string;
  /** The last model the user picked, in any browser (newer assistants). */
  lastUsed?: string | null;
  models: AssistantModel[];
} | null> {
  const response = await fetch(`${ASSISTANT_URL}/assistant/models`, {
    headers: headers(false),
  });
  return response.ok ? response.json() : null;
}

export type Rating = 'up' | 'down';

/** The user's thumbs up or down (and comment) on one of their answers. */
export const giveFeedback = (runId: string, rating: Rating, comment?: string) =>
  post(`/assistant/runs/${runId}/feedback`, {
    rating,
    ...(comment ? { comment } : {}),
  });

export type FeedbackList = {
  from: string;
  to: string;
  up: number;
  down: number;
  items: {
    runId: string;
    rating: Rating;
    comment: string | null;
    userId: number;
    userName: string | null;
    projectId: number;
    projectTitle: string | null;
    model: string | null;
    createdAt: string;
  }[];
};

/** Feedback on answers, MMU admins only (GET /assistant/admin/feedback). */
export async function getFeedback(
  from: string,
  to: string,
): Promise<FeedbackList> {
  const query = new URLSearchParams({ from, to });
  const response = await fetch(
    `${ASSISTANT_URL}/assistant/admin/feedback?${query}`,
    { headers: headers(false) },
  );
  if (!response.ok) {
    throw new Error(`/assistant/admin/feedback failed (${response.status})`);
  }
  return response.json();
}
