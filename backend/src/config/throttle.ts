import { applyDecorators, ExecutionContext, SetMetadata } from '@nestjs/common';
import { ThrottlerModuleOptions } from '@nestjs/throttler';
import { JwtService } from '@nestjs/jwt';

/**
 * Request rate limits. Two throttlers, both counted per route and per client:
 * - `default` on every route: a ceiling well above what the UI sends when a
 *   page loads, counted per signed-in user (or per IP address when the request
 *   carries no valid token), so users behind one address don't share it;
 * - `auth` only on the routes marked with `@AuthThrottle()` (login, sign-up,
 *   password reset, ...), counted per IP address, much lower.
 * The client IP is `req.ip`: behind a reverse proxy it relies on `TRUST_PROXY`.
 */

type Env = Record<string, string | undefined>;

export const AUTH_THROTTLE = 'auth-throttle';

/** Marks a route as an authentication route: the strict limit applies. */
export const AuthThrottle = () =>
  applyDecorators(SetMetadata(AUTH_THROTTLE, true));

const positive = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const THROTTLE_DEFAULTS = {
  ttlSeconds: 60,
  limit: 300,
  authTtlSeconds: 60,
  authLimit: 20,
};

export function throttleSettings(env: Env = process.env) {
  return {
    enabled: (env.THROTTLE_ENABLED ?? '').trim().toLowerCase() !== 'false',
    ttlSeconds: positive(env.THROTTLE_TTL, THROTTLE_DEFAULTS.ttlSeconds),
    limit: positive(env.THROTTLE_LIMIT, THROTTLE_DEFAULTS.limit),
    authTtlSeconds: positive(
      env.AUTH_THROTTLE_TTL,
      THROTTLE_DEFAULTS.authTtlSeconds,
    ),
    authLimit: positive(env.AUTH_THROTTLE_LIMIT, THROTTLE_DEFAULTS.authLimit),
  };
}

const isAuthRoute = (context: ExecutionContext) =>
  Reflect.getMetadata(AUTH_THROTTLE, context.getHandler()) === true;

const jwt = new JwtService();

/** `user:<id>` for a request with a valid token, else `ip:<address>`. */
export function userOrIpTracker(
  req: Record<string, any>,
  secret: string | undefined = process.env.JWT_SECRET,
): string {
  const [type, token] = String(req.headers?.authorization ?? '').split(' ');
  if (type === 'Bearer' && token && secret) {
    try {
      const payload = jwt.verify(token, { secret });
      if (payload?.sub !== undefined) return `user:${payload.sub}`;
    } catch {
      // Invalid or expired token: counted by address, like anonymous calls.
    }
  }
  return `ip:${req.ip}`;
}

export function throttlerOptions(
  env: Env = process.env,
): ThrottlerModuleOptions {
  const s = throttleSettings(env);
  return {
    skipIf: () => !s.enabled,
    throttlers: [
      {
        name: 'default',
        ttl: s.ttlSeconds * 1000,
        limit: s.limit,
        getTracker: (req) => userOrIpTracker(req, env.JWT_SECRET),
      },
      {
        name: 'auth',
        ttl: s.authTtlSeconds * 1000,
        limit: s.authLimit,
        // Replaces the common skipIf for this throttler: check both.
        skipIf: (context) => !s.enabled || !isAuthRoute(context),
        getTracker: (req) => `ip:${req.ip}`,
      },
    ],
  };
}
