import { mediaTypes } from '../enum/mediaTypes';
import {
  SafeFetchError,
  SafeFetchOptions,
  SafeFetchResponse,
  safeFetch,
} from '../utils/safe-fetch/safe-fetch';
import {
  getPeerTubeVideoID,
  getYouTubeVideoID,
  isYouTubeVideo,
} from '../utils/Custom_pipes/utils';
import { LinkProblem } from './link-check.types';

/**
 * Checks one external URL (a linked manifest or media) and says whether the
 * browser can use it. Pure: the HTTP client and the waits are injected, so
 * the tests need no network.
 */

export type Fetcher = (
  url: string,
  options?: SafeFetchOptions,
) => Promise<SafeFetchResponse>;

/** What a check found. `problem` is null when the link works. */
export interface CheckResult {
  problem: LinkProblem | null;
  /** HTTP status of the last answer, when there was one. */
  httpStatus: number | null;
  /** For admins and logs only: never sent to other users. */
  detail: string | null;
}

export type LinkKind =
  | { resource: 'manifest' }
  | { resource: 'media'; mediaType: mediaTypes | string };

export interface CheckOptions {
  /** Origin of the MMU frontend (FRONTEND_URL); null skips the CORS check. */
  frontendOrigin: string | null;
  /** Attempts for errors that may be temporary (timeouts, 429, 5xx). */
  attempts: number;
  /** Wait before attempt n (n >= 1), in ms. */
  backoffMs: (attempt: number) => number;
  fetcher?: Fetcher;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

const ok = (httpStatus: number | null = null): CheckResult => ({
  problem: null,
  httpStatus,
  detail: null,
});

const failed = (
  problem: LinkProblem,
  detail: string,
  httpStatus: number | null = null,
): CheckResult => ({ problem, httpStatus, detail: detail.slice(0, 500) });

/** Whether a failure may go away by itself, and is worth another try. */
export function isTransient(result: CheckResult): boolean {
  if (result.problem === 'unreachable') return true;
  if (result.problem !== 'http_error') return false;
  return result.httpStatus === 429 || (result.httpStatus ?? 0) >= 500;
}

/**
 * Whether an answer lets a page served from `origin` read it:
 * Access-Control-Allow-Origin is `*` or exactly that origin.
 */
export function corsAllows(headers: Headers, origin: string): boolean {
  const allowed = headers.get('access-control-allow-origin')?.trim();
  if (!allowed) return false;
  return allowed === '*' || allowed.replace(/\/+$/, '') === origin;
}

/** Same check as the manifest creation: a IIIF Manifest or Collection. */
export function looksLikeIiifManifest(json: unknown): boolean {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return false;
  const doc = json as Record<string, unknown>;
  if (!doc['@context']) return false;
  const type = String(doc.type ?? doc['@type'] ?? '');
  return /(^|:)(Manifest|Collection)$/.test(type);
}

/** An http:// resource on an https:// MMU: the browser blocks the fetch. */
function isMixedContent(url: string, frontendOrigin: string | null): boolean {
  return (
    Boolean(frontendOrigin?.startsWith('https:')) && url.startsWith('http:')
  );
}

function fetchFailure(error: unknown): CheckResult {
  if (error instanceof SafeFetchError) {
    // An address MMU refuses to call is not something the owner can fix by
    // waiting: report it as unreachable, with the reason for admins.
    return failed('unreachable', `${error.reason}: ${error.detail}`);
  }
  return failed('unreachable', String((error as Error)?.message ?? error));
}

function httpFailure(response: SafeFetchResponse): CheckResult {
  return failed(
    'http_error',
    `HTTP ${response.status} from ${response.url}`,
    response.status,
  );
}

async function checkManifestOnce(
  url: string,
  options: CheckOptions,
  fetcher: Fetcher,
): Promise<CheckResult> {
  let response: SafeFetchResponse;
  try {
    response = await fetcher(url, {
      timeoutMs: options.timeoutMs,
      headers: {
        accept: 'application/ld+json, application/json;q=0.9, */*;q=0.1',
        ...(options.frontendOrigin ? { origin: options.frontendOrigin } : {}),
      },
    });
  } catch (error) {
    return fetchFailure(error);
  }
  if (!response.ok) return httpFailure(response);
  let json: unknown;
  try {
    json = response.json();
  } catch {
    return failed('invalid', 'Not JSON', response.status);
  }
  if (!looksLikeIiifManifest(json)) {
    return failed('invalid', 'JSON but not a IIIF manifest', response.status);
  }
  if (isMixedContent(url, options.frontendOrigin)) {
    return failed('mixed_content', 'http:// manifest on https://', 200);
  }
  if (
    options.frontendOrigin &&
    !corsAllows(response.headers, options.frontendOrigin)
  ) {
    return failed(
      'cors_blocked',
      `Access-Control-Allow-Origin is "${response.headers.get('access-control-allow-origin') ?? ''}"`,
      response.status,
    );
  }
  return ok(response.status);
}

/**
 * HEAD first; some servers refuse it (405, 403, 501), then a GET of the
 * first byte only.
 */
async function headOrFirstByte(
  url: string,
  options: CheckOptions,
  fetcher: Fetcher,
): Promise<SafeFetchResponse> {
  const head = await fetcher(url, {
    method: 'HEAD',
    timeoutMs: options.timeoutMs,
  });
  if (head.ok || head.status === 404 || head.status === 410) return head;
  return fetcher(url, {
    timeoutMs: options.timeoutMs,
    headers: { range: 'bytes=0-0' },
    maxBytes: 1024 * 1024,
  });
}

async function checkFileOnce(
  url: string,
  expected: 'image' | 'video' | null,
  options: CheckOptions,
  fetcher: Fetcher,
): Promise<CheckResult> {
  let response: SafeFetchResponse;
  try {
    response = await headOrFirstByte(url, options, fetcher);
  } catch (error) {
    return fetchFailure(error);
  }
  // 206: answer to the ranged GET.
  if (!response.ok) return httpFailure(response);
  const type = (response.headers.get('content-type') ?? '').toLowerCase();
  if (expected === 'image' && type && !type.startsWith('image/')) {
    return failed('invalid', `Content-Type ${type}`, response.status);
  }
  if (
    expected === 'video' &&
    type &&
    !type.startsWith('video/') &&
    !type.startsWith('audio/') &&
    type !== 'application/octet-stream'
  ) {
    return failed('invalid', `Content-Type ${type}`, response.status);
  }
  return ok(response.status);
}

async function checkYouTubeOnce(
  url: string,
  options: CheckOptions,
  fetcher: Fetcher,
): Promise<CheckResult> {
  const id = getYouTubeVideoID(url);
  if (!id) return failed('invalid', 'No YouTube video id in the URL');
  const watch = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  try {
    const response = await fetcher(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`,
      { timeoutMs: options.timeoutMs },
    );
    // 401/403: private or embedding disabled; 404: deleted.
    return response.ok ? ok(response.status) : httpFailure(response);
  } catch (error) {
    return fetchFailure(error);
  }
}

async function checkPeerTubeOnce(
  url: string,
  videoId: string,
  options: CheckOptions,
  fetcher: Fetcher,
): Promise<CheckResult> {
  try {
    const api = `${new URL(url).origin}/api/v1/videos/${encodeURIComponent(videoId)}`;
    const response = await fetcher(api, { timeoutMs: options.timeoutMs });
    return response.ok ? ok(response.status) : httpFailure(response);
  } catch (error) {
    return fetchFailure(error);
  }
}

/** One attempt, for the kind of link at hand. */
export function checkOnce(
  url: string,
  kind: LinkKind,
  options: CheckOptions,
): Promise<CheckResult> {
  const fetcher = options.fetcher ?? safeFetch;
  if (kind.resource === 'manifest') {
    return checkManifestOnce(url, options, fetcher);
  }
  if (isYouTubeVideo(url)) return checkYouTubeOnce(url, options, fetcher);
  const peerTubeId =
    kind.mediaType === mediaTypes.VIDEO ? getPeerTubeVideoID(url) : null;
  if (peerTubeId) {
    return checkPeerTubeOnce(url, peerTubeId, options, fetcher);
  }
  const expected =
    kind.mediaType === mediaTypes.IMAGE
      ? 'image'
      : kind.mediaType === mediaTypes.VIDEO ||
          kind.mediaType === mediaTypes.AUDIO
        ? 'video'
        : null;
  return checkFileOnce(url, expected, options, fetcher);
}

/**
 * Checks a link, trying again on errors that may be temporary. A 404, a
 * wrong content or a CORS refusal is final at once.
 */
export async function checkLink(
  url: string,
  kind: LinkKind,
  options: CheckOptions,
): Promise<CheckResult> {
  const sleep =
    options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const attempts = Math.max(1, options.attempts);
  let result = await checkOnce(url, kind, options);
  for (let attempt = 1; attempt < attempts && isTransient(result); attempt++) {
    await sleep(options.backoffMs(attempt));
    result = await checkOnce(url, kind, options);
  }
  return result;
}
