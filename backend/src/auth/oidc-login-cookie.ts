import { CookieOptions } from 'express';

/**
 * Values generated when MMU starts an OpenID Connect login, kept in a
 * short-lived httpOnly cookie on the backend until the provider sends the
 * browser back to the frontend callback page with a code.
 */
export interface OidcLoginChecks {
  state: string;
  nonce: string;
  code_verifier: string;
  /** Redirect URI sent in the authorization request (must be reused). */
  redirect_uri: string;
}

export const OIDC_LOGIN_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;

/** Error code of a 401 that the frontend answers by restarting the login. */
export const OIDC_LOGIN_REQUIRED = 'login_required';

/** True when the backend is served over HTTPS (`BACKEND_URL`). */
function isSecure(env: NodeJS.ProcessEnv): boolean {
  return (env.BACKEND_URL ?? '').trim().toLowerCase().startsWith('https://');
}

/**
 * `SameSite` of the login cookie: `lax` by default (frontend and backend on
 * the same site, e.g. `mmu.example.org` and `mmu-backend.example.org`), `none`
 * only for a deployment where they are on different sites.
 */
export function oidcLoginCookieSameSite(
  env: NodeJS.ProcessEnv = process.env,
): 'lax' | 'none' {
  return env.OIDC_LOGIN_COOKIE_SAMESITE?.trim().toLowerCase() === 'none'
    ? 'none'
    : 'lax';
}

/**
 * Over HTTPS the `__Host-` prefix makes the browser refuse the cookie when it
 * is set by another host of the same site or with a Domain attribute, so a
 * sibling subdomain cannot plant its own login values.
 */
export function oidcLoginCookieName(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return isSecure(env) ? '__Host-mmu_oidc_login' : 'mmu_oidc_login';
}

export function oidcLoginCookieOptions(
  env: NodeJS.ProcessEnv = process.env,
): CookieOptions {
  const sameSite = oidcLoginCookieSameSite(env);
  return {
    httpOnly: true,
    secure: isSecure(env) || sameSite === 'none',
    sameSite,
    path: '/',
    maxAge: OIDC_LOGIN_COOKIE_MAX_AGE_MS,
  };
}

export function encodeOidcLoginChecks(checks: OidcLoginChecks): string {
  return Buffer.from(JSON.stringify(checks)).toString('base64url');
}

export function decodeOidcLoginChecks(value: unknown): OidcLoginChecks | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    const { state, nonce, code_verifier, redirect_uri } = parsed ?? {};
    const fields = [state, nonce, code_verifier, redirect_uri];
    if (fields.some((field) => typeof field !== 'string' || !field)) {
      return null;
    }
    return { state, nonce, code_verifier, redirect_uri };
  } catch {
    return null;
  }
}

/** Reads one cookie from a raw `Cookie` header (no cookie-parser in MMU). */
export function readCookie(
  header: string | undefined,
  name: string,
): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return undefined;
}
