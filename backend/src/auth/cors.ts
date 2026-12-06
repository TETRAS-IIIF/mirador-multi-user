import {
  CorsOptions,
  CorsOptionsDelegate,
} from '@nestjs/common/interfaces/external/cors-options.interface';
import { credentialedCorsOrigins } from './utils';

/**
 * Per-request CORS: `base` (see `corsOptions` in config/http-security), except
 * that the frontend origins (`FRONTEND_URL`, `OIDC_ALLOWED_REDIRECT_URIS`) may
 * send credentials: the OIDC code exchange needs the login cookie set by
 * `GET /auth/oidc/login`. The API itself uses bearer tokens.
 */
export function withCredentialedFrontend(
  base: CorsOptions,
  env: NodeJS.ProcessEnv = process.env,
): CorsOptionsDelegate<{ headers: { origin?: string } }> {
  const credentialed = credentialedCorsOrigins(env);
  return (req, callback) => {
    const origin = req.headers.origin;
    callback(
      null,
      origin && credentialed.includes(origin)
        ? { ...base, origin, credentials: true }
        : base,
    );
  };
}
