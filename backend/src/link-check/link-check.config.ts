/**
 * Settings of the broken link check, read from the environment each time
 * (tests change them). Documented in ENVIRONMENT.md.
 */

function intFrom(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export interface LinkCheckConfig {
  enabled: boolean;
  cron: string;
  attempts: number;
  /** Waits between attempts, in ms: attempt 1, 2, then the last one again. */
  backoffMs: number[];
  concurrency: number;
  brokenAfter: number;
  timeoutMs: number;
  mails: boolean;
  frontendOrigin: string | null;
}

/** Origin of FRONTEND_URL, used for the CORS and mixed content checks. */
export function frontendOrigin(
  value = process.env.FRONTEND_URL,
): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function linkCheckConfig(
  env: NodeJS.ProcessEnv = process.env,
): LinkCheckConfig {
  return {
    enabled: env.LINK_CHECK_ENABLED === 'true',
    cron: env.LINK_CHECK_CRON?.trim() || '0 3 * * *',
    attempts: intFrom(env.LINK_CHECK_RETRIES, 3, 1, 10),
    backoffMs: [30_000, 120_000],
    concurrency: intFrom(env.LINK_CHECK_CONCURRENCY, 5, 1, 50),
    brokenAfter: intFrom(env.LINK_CHECK_BROKEN_AFTER, 2, 1, 30),
    timeoutMs: intFrom(env.LINK_CHECK_TIMEOUT_MS, 15_000, 1_000, 120_000),
    mails: env.LINK_CHECK_MAILS !== 'false',
    frontendOrigin: frontendOrigin(env.FRONTEND_URL),
  };
}
