// Helpers for the "internal server error" notification mail sent to the
// admin: strip credentials from what goes into the mail, and limit how many
// mails a burst of errors can trigger.

export const REDACTED = '[REDACTED]';

/** Keys whose value never goes into a notification mail. */
const SENSITIVE_KEY =
  /pass|secret|token|key|code|authori[sz]ation|cookie|credential|session|jwt|signature/i;

/** JSON Web Tokens (reset links, access tokens) found inside free text. */
const JWT_PATTERN = /\beyJ[\w-]*\.[\w-]+\.[\w-]*/g;

/** Bearer / Basic credentials found inside free text. */
const AUTH_SCHEME_PATTERN = /\b(Bearer|Basic)\s+[\w.~+/=-]+/gi;

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING_LENGTH = 1000;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

/** Masks tokens that appear inside a string (messages, stack traces, urls). */
export function redactString(value: string): string {
  return value
    .replace(JWT_PATTERN, REDACTED)
    .replace(AUTH_SCHEME_PATTERN, `$1 ${REDACTED}`);
}

/**
 * Returns a copy of `value` where every property with a sensitive name is
 * replaced by `[REDACTED]`, at any depth. Never mutates the input.
 */
export function redactSensitive(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (typeof value === 'string') {
    const redacted = redactString(value);
    return redacted.length > MAX_STRING_LENGTH
      ? `${redacted.slice(0, MAX_STRING_LENGTH)}… [truncated]`
      : redacted;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Buffer.isBuffer(value)) {
    return `[binary, ${value.length} bytes]`;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (seen.has(value)) {
    return '[circular]';
  }
  if (depth >= MAX_DEPTH) {
    return '[truncated]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => redactSensitive(item, depth + 1, seen));
    if (value.length > MAX_ARRAY_ITEMS) {
      items.push(`… ${value.length - MAX_ARRAY_ITEMS} more items`);
    }
    return items;
  }

  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    result[key] = isSensitiveKey(key)
      ? REDACTED
      : redactSensitive(child, depth + 1, seen);
  }
  return result;
}

/** Masks sensitive query parameters (`?token=…`) and tokens in the path. */
export function redactUrl(url: string): string {
  if (!url) {
    return url;
  }
  const queryStart = url.indexOf('?');
  if (queryStart === -1) {
    return redactString(url);
  }
  const path = redactString(url.slice(0, queryStart));
  const params = new URLSearchParams(url.slice(queryStart + 1));
  const redacted = new URLSearchParams();
  for (const [key, value] of params) {
    redacted.append(key, isSensitiveKey(key) ? REDACTED : redactString(value));
  }
  return `${path}?${redacted.toString()}`;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Groups errors that differ only by ids: same method, same route shape
 * (numbers and hex/uuid segments replaced), same message shape.
 */
export function errorSignature(
  method: string,
  url: string,
  message: string,
): string {
  const normalize = (text: string) =>
    (text ?? '')
      .replace(/[0-9a-f]{8,}(-[0-9a-f]{4,})*/gi, ':id')
      .replace(/\d+/g, ':n');
  const path = (url ?? '').split('?')[0];
  return `${method} ${normalize(path)} ${normalize(message).slice(0, 200)}`;
}

export interface ErrorNotificationThrottleOptions {
  /** The same signature is mailed at most once per this window. */
  dedupWindowMs: number;
  /** Hard cap on mails over any rolling hour, all signatures together. */
  maxPerHour: number;
  /** Signatures remembered at once, oldest dropped first. */
  maxTrackedSignatures?: number;
  now?: () => number;
}

export type ThrottleDecision =
  | { send: true; suppressedSinceLast: number }
  | { send: false };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** In-memory limiter for error notification mails (per backend process). */
export class ErrorNotificationThrottle {
  private readonly lastSent = new Map<
    string,
    { at: number; suppressed: number }
  >();
  private sentTimes: number[] = [];
  private readonly now: () => number;
  private readonly maxTracked: number;

  constructor(private readonly options: ErrorNotificationThrottleOptions) {
    this.now = options.now ?? Date.now;
    this.maxTracked = options.maxTrackedSignatures ?? 500;
  }

  check(signature: string): ThrottleDecision {
    const now = this.now();
    this.sentTimes = this.sentTimes.filter((at) => now - at < HOUR_MS);
    for (const [key, entry] of this.lastSent) {
      const age = now - entry.at;
      // Keep an expired entry that still has suppressed errors to report,
      // so the next mail for it can say how many were skipped.
      if (
        (age >= this.options.dedupWindowMs && entry.suppressed === 0) ||
        age >= DAY_MS
      ) {
        this.lastSent.delete(key);
      }
    }

    const previous = this.lastSent.get(signature);
    if (previous && now - previous.at < this.options.dedupWindowMs) {
      previous.suppressed += 1;
      return { send: false };
    }
    if (this.sentTimes.length >= this.options.maxPerHour) {
      if (previous) {
        previous.suppressed += 1;
      }
      return { send: false };
    }

    const suppressedSinceLast = previous?.suppressed ?? 0;
    this.lastSent.delete(signature);
    if (this.lastSent.size >= this.maxTracked) {
      const oldest = this.lastSent.keys().next().value;
      this.lastSent.delete(oldest);
    }
    this.lastSent.set(signature, { at: now, suppressed: 0 });
    this.sentTimes.push(now);
    return { send: true, suppressedSinceLast };
  }
}

function positiveIntFromEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function throttleOptionsFromEnv(): ErrorNotificationThrottleOptions {
  return {
    dedupWindowMs:
      positiveIntFromEnv('ERROR_MAIL_DEDUP_MINUTES', 15) * 60 * 1000,
    maxPerHour: positiveIntFromEnv('ERROR_MAIL_MAX_PER_HOUR', 20),
  };
}

let sharedThrottle: ErrorNotificationThrottle | undefined;

/**
 * One limiter for the whole process: EmailServerService is instantiated by
 * several modules, and every instance must share the same budget.
 */
export function sharedErrorNotificationThrottle(): ErrorNotificationThrottle {
  sharedThrottle ??= new ErrorNotificationThrottle(throttleOptionsFromEnv());
  return sharedThrottle;
}
