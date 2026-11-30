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
// Note : you need to update also constant in frontend/src/utils/utils.ts
export const PASSWORD_MINIMUM_LENGTH = 8;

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
