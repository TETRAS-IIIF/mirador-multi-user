import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import helmet, { HelmetOptions } from 'helmet';
import { withCredentialedFrontend } from '../auth/cors';

/**
 * HTTP-level hardening of the API: security headers, CORS, proxy trust and
 * Swagger exposure. Every value comes from the environment, read once at
 * startup, with defaults that keep the usual deployments working.
 */

type Env = Record<string, string | undefined>;

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/** `https://app.example.org/` and `https://app.example.org` are one origin. */
const normalizeOrigin = (origin: string) => origin.replace(/\/+$/, '');

/**
 * Origins allowed to call the API from a browser: the frontend
 * (`FRONTEND_URL`) plus `API_CORS_ORIGINS` (comma-separated).
 * `API_CORS_ORIGINS=*` accepts every origin, as before this setting existed.
 */
export function corsOrigins(env: Env = process.env): '*' | string[] {
  const extra = list(env.API_CORS_ORIGINS);
  if (extra.includes('*')) return '*';
  return [...new Set([...list(env.FRONTEND_URL), ...extra])].map(
    normalizeOrigin,
  );
}

export function corsOptions(env: Env = process.env): CorsOptions {
  const allowed = corsOrigins(env);
  if (allowed === '*') return { origin: '*' };
  return {
    // Requests without an Origin header (server-to-server calls, curl) are
    // not CORS requests: they are let through, as the browser is not involved.
    origin: (origin, callback) =>
      callback(null, !origin || allowed.includes(normalizeOrigin(origin))),
  };
}

/**
 * Express `trust proxy` setting, so that `req.ip` is the client's address and
 * not the reverse proxy's (rate limiting relies on it).
 * Unset: one proxy hop (Traefik in the provided compose files).
 * `false`/`0`: no proxy. A number: that many hops. Anything else is passed to
 * Express as is (e.g. `loopback, 172.16.0.0/12`).
 */
export function trustProxy(env: Env = process.env): boolean | number | string {
  const value = (env.TRUST_PROXY ?? '').trim();
  if (value === '') return 1;
  if (value === 'false') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

/**
 * Swagger UI and the OpenAPI document: on unless `NODE_ENV=production`;
 * `SWAGGER_ENABLED=true|false` overrides it either way.
 */
export function swaggerEnabled(env: Env = process.env): boolean {
  const value = (env.SWAGGER_ENABLED ?? '').trim().toLowerCase();
  if (value === 'true') return true;
  if (value === 'false') return false;
  return env.NODE_ENV !== 'production';
}

/**
 * Security headers for a JSON API. Helmet's defaults, except:
 * - `crossOriginResourcePolicy` is off: the frontend is usually served from
 *   another host than the API, and CORS already decides who may read it.
 * The default Content-Security-Policy (`default-src 'self'`) is kept: JSON
 * responses ignore it, and Swagger UI only loads its own same-origin assets.
 */
export const helmetOptions: HelmetOptions = {
  crossOriginResourcePolicy: false,
};

export function applyHttpSecurity(
  app: INestApplication,
  env: Env = process.env,
) {
  (app as NestExpressApplication).set('trust proxy', trustProxy(env));
  app.use(helmet(helmetOptions));
  app.enableCors(withCredentialedFrontend(corsOptions(env), env));
}
