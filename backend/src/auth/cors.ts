import {
  CorsOptions,
  CorsOptionsDelegate,
} from '@nestjs/common/interfaces/external/cors-options.interface';
import { credentialedCorsOrigins } from './utils';

/**
 * CORS as before (any origin, no credentials), except that the frontend's
 * own origin may send credentials: the OIDC code exchange needs the login
 * cookie set by `GET /auth/oidc/login`. The API itself uses bearer tokens.
 */
export const corsOptionsDelegate: CorsOptionsDelegate<{
  headers: { origin?: string };
}> = (req, callback) => {
  const origin = req.headers.origin;
  const options: CorsOptions =
    origin && credentialedCorsOrigins().includes(origin)
      ? { origin, credentials: true }
      : {};
  callback(null, options);
};
