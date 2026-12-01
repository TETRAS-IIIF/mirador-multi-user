import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { isIP } from 'node:net';
import { isBlockedAddress } from './ip-ranges';

/**
 * fetch() for URLs that come from users (media links, manifest links, and
 * URLs found in what those return).
 *
 * Without it any logged-in user could make the backend request internal
 * services (database, Caddy, cloud metadata...). It:
 * - accepts http and https only, without user name or password;
 * - resolves the host itself and refuses loopback, private, link-local,
 *   CGNAT, multicast and reserved addresses (see ip-ranges.ts). The check
 *   is in the connection's own lookup, so the address checked is the one
 *   connected to (no DNS rebinding between check and connection);
 * - follows at most MAX_REDIRECTS redirects, each hop checked again;
 * - stops after a timeout and refuses bodies above a size cap.
 *
 * Hosts listed in URL_FETCH_ALLOWED_HOSTS (comma-separated "host" or
 * "host:port") skip the address check, for self-hosted setups that serve
 * manifests or media from an internal host. So does MMU's own file server
 * (the exact origin of CADDY_URL), whose public name may resolve to a
 * private address on an intranet.
 *
 * Errors are SafeFetchError: their message is generic and safe to send to
 * the client; `detail` says what happened, for the logs only.
 */

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
const MAX_REDIRECTS = 5;

export type SafeFetchReason =
  | 'invalid_url'
  | 'forbidden_destination'
  | 'too_many_redirects'
  | 'too_large'
  | 'timeout'
  | 'network';

export class SafeFetchError extends Error {
  constructor(
    readonly reason: SafeFetchReason,
    readonly detail: string,
  ) {
    super('The URL could not be fetched.');
    this.name = 'SafeFetchError';
  }
}

export interface SafeFetchResponse {
  ok: boolean;
  status: number;
  /** URL of the last hop, after redirects. */
  url: string;
  headers: Headers;
  body: Buffer;
  text(): string;
  json(): any;
}

type Resolve = (
  hostname: string,
  options: { all: true },
  callback: (error: Error | null, addresses: LookupAddress[]) => void,
) => void;

export interface SafeFetchOptions {
  method?: 'GET' | 'HEAD';
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
  /**
   * Skip the address check for this exact host. Only for URLs whose host is
   * a constant of the code (e.g. the internal file server), never for a
   * host taken from user input.
   */
  trustedHost?: string;
  /** DNS resolver, for tests. */
  resolve?: Resolve;
}

/** URL_FETCH_ALLOWED_HOSTS as a list of lower-case "host" or "host:port". */
export function allowedHostsFromEnv(): string[] {
  return (process.env.URL_FETCH_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((h) =>
      h
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, ''),
    )
    .filter(Boolean);
}

/** URL for the logs, without query string (it may hold an API key). */
function forLog(url: URL | string): string {
  try {
    const u = new URL(String(url));
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return String(url).slice(0, 200);
  }
}

function hostKey(url: URL) {
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return {
    hostname,
    hostPort: url.port ? `${hostname}:${url.port}` : hostname,
  };
}

/** Origin of MMU's own file server (CADDY_URL), or null. */
function ownFileServerOrigin(): string | null {
  try {
    return process.env.CADDY_URL ? new URL(process.env.CADDY_URL).origin : null;
  } catch {
    return null;
  }
}

function isExempt(url: URL, allowedHosts: string[], trustedHost?: string) {
  const { hostname, hostPort } = hostKey(url);
  if (trustedHost && hostname === trustedHost.toLowerCase()) return true;
  // MMU's own file server, same scheme, host and port only.
  if (url.origin === ownFileServerOrigin()) return true;
  return allowedHosts.includes(hostname) || allowedHosts.includes(hostPort);
}

/** Parses and checks a URL before any connection. Throws SafeFetchError. */
export function checkUrl(
  rawUrl: string,
  allowedHosts: string[] = allowedHostsFromEnv(),
  trustedHost?: string,
): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeFetchError(
      'invalid_url',
      `Not a valid URL: ${forLog(rawUrl)}`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SafeFetchError('invalid_url', `Protocol ${url.protocol} refused`);
  }
  if (url.username || url.password) {
    throw new SafeFetchError(
      'invalid_url',
      `URL with credentials refused (host ${url.hostname})`,
    );
  }
  if (isExempt(url, allowedHosts, trustedHost)) return url;
  const { hostname } = hostKey(url);
  // IP literals are not looked up: check them here.
  if (isIP(hostname) && isBlockedAddress(hostname)) {
    throw new SafeFetchError(
      'forbidden_destination',
      `Address ${hostname} is private or reserved: ${forLog(url)}`,
    );
  }
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    throw new SafeFetchError(
      'forbidden_destination',
      `Host ${hostname} is local: ${forLog(url)}`,
    );
  }
  return url;
}

function requestOnce(
  url: URL,
  options: SafeFetchOptions,
  exempt: boolean,
  maxBytes: number,
  signal: AbortSignal,
): Promise<{
  status: number;
  headers: Headers;
  body: Buffer;
}> {
  const resolve = options.resolve ?? (dnsLookup as unknown as Resolve);
  const lookup = (
    hostname: string,
    lookupOptions: { all?: boolean },
    callback: (...args: unknown[]) => void,
  ) => {
    resolve(hostname, { all: true }, (error, addresses) => {
      if (error) return callback(error);
      if (!addresses?.length) {
        return callback(
          new SafeFetchError('network', `No address for ${hostname}`),
        );
      }
      const blocked = exempt
        ? undefined
        : addresses.find((a) => isBlockedAddress(a.address));
      if (blocked) {
        return callback(
          new SafeFetchError(
            'forbidden_destination',
            `${hostname} resolves to a private or reserved address (${blocked.address})`,
          ),
        );
      }
      if (lookupOptions.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };

  return new Promise((done, fail) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(
      url,
      {
        method: options.method ?? 'GET',
        lookup: lookup as never,
        signal,
        // A fresh connection per request: a pooled socket would skip lookup.
        agent: false,
        headers: {
          accept: '*/*',
          'user-agent': 'mirador-multi-user',
          ...options.headers,
        },
      },
      (response) => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (value === undefined) continue;
          for (const v of Array.isArray(value) ? value : [value]) {
            headers.append(name, v);
          }
        }
        const status = response.statusCode ?? 502;
        const declared = Number(response.headers['content-length']);
        if (Number.isFinite(declared) && declared > maxBytes) {
          request.destroy(
            new SafeFetchError(
              'too_large',
              `${forLog(url)} declares ${declared} bytes (max ${maxBytes})`,
            ),
          );
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let tooLarge = false;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            tooLarge = true;
            fail(
              new SafeFetchError(
                'too_large',
                `${forLog(url)} is larger than ${maxBytes} bytes`,
              ),
            );
            request.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.on('error', fail);
        response.on('end', () => {
          if (!tooLarge) done({ status, headers, body: Buffer.concat(chunks) });
        });
      },
    );
    request.on('error', fail);
    request.end();
  });
}

/**
 * Fetches a user-supplied URL safely (see the top of this file). Resolves
 * with the response of the last hop, whatever its status; rejects with a
 * SafeFetchError.
 */
export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResponse> {
  const allowedHosts = allowedHostsFromEnv();
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let current = rawUrl;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const url = checkUrl(current, allowedHosts, options.trustedHost);
      const exempt = isExempt(url, allowedHosts, options.trustedHost);
      let result: Awaited<ReturnType<typeof requestOnce>>;
      try {
        result = await requestOnce(
          url,
          options,
          exempt,
          maxBytes,
          controller.signal,
        );
      } catch (error) {
        if (error instanceof SafeFetchError) throw error;
        if (controller.signal.aborted) {
          throw new SafeFetchError(
            'timeout',
            `${forLog(url)} did not answer within ${timeoutMs} ms`,
          );
        }
        throw new SafeFetchError(
          'network',
          `${forLog(url)}: ${(error as Error)?.message}`,
        );
      }
      const location = result.headers.get('location');
      if ([301, 302, 303, 307, 308].includes(result.status) && location) {
        current = new URL(location, url).toString();
        continue;
      }
      const { status, headers, body } = result;
      return {
        ok: status >= 200 && status < 300,
        status,
        url: url.toString(),
        headers,
        body,
        text: () => body.toString('utf8'),
        json: () => JSON.parse(body.toString('utf8')),
      };
    }
    throw new SafeFetchError(
      'too_many_redirects',
      `More than ${MAX_REDIRECTS} redirects from ${forLog(rawUrl)}`,
    );
  } finally {
    clearTimeout(timer);
  }
}
