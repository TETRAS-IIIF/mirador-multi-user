/***********************************************************
 * Short-lived tokens for the IIIF Image server (Cantaloupe).
 *
 * When IIIF_IMAGE_AUTH=on, Cantaloupe asks the backend whether a request
 * may be served (see internal-media-access.controller.ts). The caller is
 * identified by a token the backend gave to a logged-in user
 * (GET /media/image-token) and that the client passes to Cantaloupe as
 * `?token=` or `Authorization: Bearer`.
 *
 * Format: `v1.<payload>.<signature>`, both parts base64url. The payload is
 * `{"sub":<user id>,"exp":<unix seconds>}`; the signature is the
 * HMAC-SHA256 of `v1.<payload>` with IIIF_IMAGE_TOKEN_SECRET. It is not a
 * JWT on purpose: it is signed with its own secret, so it cannot be used
 * on the REST API, and a REST API token is not accepted here.
 **********************************************************/
import { createHmac, timingSafeEqual } from 'crypto';

/** Lifetime of an image token, in seconds. */
export const IMAGE_TOKEN_TTL_SECONDS = 15 * 60;

const VERSION = 'v1';

export interface ImageTokenPayload {
  /** User id. */
  sub: number;
  /** Expiry, unix time in seconds. */
  exp: number;
}

const sign = (data: string, secret: string) =>
  createHmac('sha256', secret).update(data).digest('base64url');

/** Secret used to sign image tokens, or '' when tokens are disabled. */
export function imageTokenSecret(): string {
  return (process.env.IIIF_IMAGE_TOKEN_SECRET ?? '').trim();
}

/** Signs a token for `userId`, valid IMAGE_TOKEN_TTL_SECONDS from `now`. */
export function createImageToken(
  userId: number,
  secret: string,
  now: number = Date.now(),
): { token: string; expiresAt: number } {
  if (!secret) throw new Error('IIIF_IMAGE_TOKEN_SECRET is not set');
  const exp = Math.floor(now / 1000) + IMAGE_TOKEN_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp })).toString(
    'base64url',
  );
  const data = `${VERSION}.${payload}`;
  return { token: `${data}.${sign(data, secret)}`, expiresAt: exp };
}

/**
 * Payload of a valid, unexpired token signed with `secret`, or null
 * (malformed, wrong signature, expired, no secret).
 */
export function verifyImageToken(
  token: string | undefined | null,
  secret: string,
  now: number = Date.now(),
): ImageTokenPayload | null {
  if (!secret || !token || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION) return null;
  const [version, payload, signature] = parts;
  const expected = Buffer.from(sign(`${version}.${payload}`, secret));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (
      !Number.isInteger(decoded?.sub) ||
      !Number.isInteger(decoded?.exp) ||
      decoded.exp <= Math.floor(now / 1000)
    ) {
      return null;
    }
    return { sub: decoded.sub, exp: decoded.exp };
  } catch {
    return null;
  }
}
