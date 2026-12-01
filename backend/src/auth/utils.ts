export type OpenIDUser = {
  claims: {
    sub: string;
    email: string;
    email_verified?: boolean;
    name?: string;
    preferred_username?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
    locale?: string;
    updated_at?: number;
    [key: string]: any;
  };
  id_token?: string;
  access_token?: string;
  refresh_token?: string;
};
export const DEFAULT_JWT_EXPIRES_IN = '24h';
const JWT_EXPIRES_IN_PATTERN = /^[1-9]\d*(ms|s|m|h|d|w|y)?$/;

/**
 * Lifetime of login tokens, from JWT_EXPIRES_IN: a number of seconds
 * (`3600`) or a number with a unit (`ms`, `s`, `m`, `h`, `d`, `w`, `y`, e.g.
 * `8h`). Empty or invalid: 24h.
 */
export function jwtExpiresIn(
  value = process.env.JWT_EXPIRES_IN,
): number | `${number}${'ms' | 's' | 'm' | 'h' | 'd' | 'w' | 'y'}` {
  const raw = (value ?? '').trim();
  if (!JWT_EXPIRES_IN_PATTERN.test(raw)) {
    return DEFAULT_JWT_EXPIRES_IN;
  }
  // jsonwebtoken reads a bare numeric string as milliseconds: pass a number.
  return /^\d+$/.test(raw) ? Number(raw) : (raw as `${number}h`);
}

/** Path of the frontend page that receives the OIDC authorization code. */
export const OIDC_CALLBACK_PATH = '/auth/openId-callback';

/**
 * Redirect URIs accepted by `POST /auth/openid-exchange`, compared exactly:
 * `OIDC_REDIRECT_URI`, the frontend callback page under `FRONTEND_URL`, and
 * any extra URI listed (comma-separated) in `OIDC_ALLOWED_REDIRECT_URIS`.
 */
export function allowedOidcRedirectUris(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const uris = new Set<string>();
  const add = (uri?: string) => {
    const value = uri?.trim();
    if (value) uris.add(value);
  };
  add(env.OIDC_REDIRECT_URI);
  const frontendUrl = env.FRONTEND_URL?.trim().replace(/\/+$/, '');
  if (frontendUrl) add(`${frontendUrl}${OIDC_CALLBACK_PATH}`);
  for (const uri of (env.OIDC_ALLOWED_REDIRECT_URIS ?? '').split(',')) {
    add(uri);
  }
  return [...uris];
}

/**
 * Redirect URI of a login started by MMU without an explicit one:
 * `OIDC_REDIRECT_URI`, else the frontend callback page under `FRONTEND_URL`.
 */
export function defaultOidcRedirectUri(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const configured = env.OIDC_REDIRECT_URI?.trim();
  if (configured) return configured;
  const frontendUrl = env.FRONTEND_URL?.trim().replace(/\/+$/, '');
  return frontendUrl ? `${frontendUrl}${OIDC_CALLBACK_PATH}` : undefined;
}

/**
 * Origins allowed to call the backend with credentials (the OIDC login
 * cookie): the origin of `FRONTEND_URL` and of every allowed redirect URI.
 */
export function credentialedCorsOrigins(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const origins = new Set<string>();
  for (const uri of [env.FRONTEND_URL, ...allowedOidcRedirectUris(env)]) {
    try {
      if (uri?.trim()) origins.add(new URL(uri.trim()).origin);
    } catch {
      // not a URL: ignored
    }
  }
  return [...origins];
}
