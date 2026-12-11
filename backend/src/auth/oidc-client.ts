import {
  allowInsecureRequests,
  ClientAuth,
  ClientSecretBasic,
  ClientSecretPost,
  Configuration,
  discovery,
} from 'openid-client';

const DISCOVERY_PATH = '/.well-known/openid-configuration';

/**
 * Client authentication at the token endpoint: `client_secret_basic`, or
 * `client_secret_post` when the provider announces that it supports POST and
 * not Basic. (openid-client 6 alone would always use POST, which a client
 * registered for Basic only may refuse.)
 */
function clientSecretAuth(clientSecret: string | undefined): ClientAuth {
  const basic = ClientSecretBasic(clientSecret);
  const post = ClientSecretPost(clientSecret);
  return (server, client, body, headers) => {
    const supported = server.token_endpoint_auth_methods_supported;
    const usePost =
      supported?.includes('client_secret_post') &&
      !supported.includes('client_secret_basic');
    return (usePost ? post : basic)(server, client, body, headers);
  };
}

/**
 * Discovers the provider at `issuerUrl` (`OIDC_ISSUER`) and returns the
 * configuration of the MMU client (`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`).
 *
 * - The address of the discovery document is given in full, so `OIDC_ISSUER`
 *   may differ from the announced issuer (trailing slash, internal host name).
 *   Tokens are still checked against the announced issuer.
 * - Plain HTTP is only accepted when `OIDC_ISSUER` itself is an HTTP URL (a
 *   local or internal provider).
 */
export async function discoverOidcClient(
  issuerUrl: string,
): Promise<Configuration> {
  const url = new URL(issuerUrl);
  if (!url.pathname.includes('/.well-known/')) {
    url.pathname = url.pathname.replace(/\/$/, '') + DISCOVERY_PATH;
  }
  return discovery(
    url,
    process.env.OIDC_CLIENT_ID!,
    undefined,
    clientSecretAuth(process.env.OIDC_CLIENT_SECRET),
    { execute: url.protocol === 'http:' ? [allowInsecureRequests] : [] },
  );
}
