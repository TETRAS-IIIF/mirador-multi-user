// Content Security Policy of the frontend, shared by the Vite dev server
// (vite.config.ts) and the production `serve` (entrypoint.sh, through
// `node csp.mjs serve-config <file>`).
//
// The policy is built from the URLs the frontend already knows
// (VITE_BACKEND_URL, VITE_CADDY_URL, VITE_ASSISTANT_URL, VITE_OIDC_ISSUER)
// plus a few CSP_* variables documented in ENVIRONMENT.md.

import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CSP_MODES = ['report-only', 'enforce', 'off'];

// Scripts loaded at runtime from third-party hosts:
// - YouTube iframe API (Mirador video player, @celluloid/react-player);
// - PeerTube embed API (react-player, unpkg.com);
// - Monaco editor (@monaco-editor/react loads it from cdn.jsdelivr.net);
// - hls.js / flv.js (cdn.jsdelivr.net) and dash.js (cdnjs) for streams.
const SCRIPT_HOSTS = [
  'https://www.youtube.com',
  'https://unpkg.com',
  'https://cdn.jsdelivr.net',
  'https://cdnjs.cloudflare.com',
];

const URL_VARIABLES = [
  'VITE_BACKEND_URL',
  'VITE_CADDY_URL',
  'VITE_ASSISTANT_URL',
  'VITE_OIDC_ISSUER',
];

function originOf(value) {
  if (!value) return null;
  try {
    const { origin } = new URL(value.trim());
    return origin && origin !== 'null' ? origin : null;
  } catch {
    return null;
  }
}

function splitList(value) {
  return (value ?? '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** CSP_MODE, defaulting to report-only; unknown values fall back to it too. */
export function cspMode(env) {
  const mode = (env.CSP_MODE ?? '').trim().toLowerCase();
  return CSP_MODES.includes(mode) ? mode : 'report-only';
}

/** Name of the response header for the mode, or null when CSP is off. */
export function cspHeaderName(env) {
  const mode = cspMode(env);
  if (mode === 'off') return null;
  return mode === 'enforce'
    ? 'Content-Security-Policy'
    : 'Content-Security-Policy-Report-Only';
}

/**
 * Builds the policy string.
 * @param {Record<string, string | undefined>} env
 * @param {{ dev?: boolean }} [options] dev: Vite dev server (inline
 *   React Refresh preamble, HMR websocket).
 */
export function buildCsp(env, { dev = false } = {}) {
  const origins = [
    ...new Set(URL_VARIABLES.map((name) => originOf(env[name])).filter(Boolean)),
  ];
  const extra = splitList(env.CSP_EXTRA_SOURCES);
  // Manifests, images and videos come from any IIIF server, so these
  // directives allow any https host (which covers the instance's own
  // backend, Caddy, assistant and OIDC URLs), and any http host too when one
  // of those URLs is plain http (local or http-only instance).
  const insecure = origins.some((origin) => origin.startsWith('http:'));
  const anyHost = insecure ? ['https:', 'http:'] : ['https:'];
  const frameAncestors = splitList(env.CSP_FRAME_ANCESTORS);

  const directives = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      ...(dev ? ["'unsafe-inline'"] : []),
      ...SCRIPT_HOSTS,
      ...splitList(env.CSP_SCRIPT_SRC_EXTRA),
    ],
    // MUI/emotion and Mirador inject inline styles; Monaco loads its CSS
    // from cdn.jsdelivr.net.
    'style-src': ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
    'font-src': ["'self'", 'data:', 'https://cdn.jsdelivr.net'],
    'img-src': ["'self'", 'data:', 'blob:', ...anyHost, ...extra],
    'media-src': ["'self'", 'data:', 'blob:', ...anyHost, ...extra],
    'connect-src': [
      "'self'",
      ...anyHost,
      ...(dev ? ['ws:', 'wss:'] : []),
      ...extra,
    ],
    // Media previews on Caddy, YouTube and PeerTube (any instance) players,
    // IIIF auth login windows.
    'frame-src': ["'self'", ...anyHost, ...extra],
    'worker-src': ["'self'", 'blob:', 'data:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    // Public viewer pages (/mirador/*, /manifest/*) are meant to be embedded
    // on other sites with the iframe code from the snapshot dialog.
    'frame-ancestors': frameAncestors.length ? frameAncestors : ['*'],
  };

  const parts = Object.entries(directives).map(
    ([name, sources]) => `${name} ${[...new Set(sources)].join(' ')}`,
  );
  const reportUri = (env.CSP_REPORT_URI ?? '').trim();
  if (reportUri) parts.push(`report-uri ${reportUri}`);
  return parts.join('; ');
}

/** Headers to add to every response ({} when CSP_MODE=off). */
export function cspHeaders(env, options) {
  const name = cspHeaderName(env);
  return name ? { [name]: buildCsp(env, options) } : {};
}

/** `serve` configuration (serve.json) carrying the CSP header. */
export function serveConfig(env) {
  const headers = Object.entries(cspHeaders(env)).map(([key, value]) => ({
    key,
    value,
  }));
  return headers.length ? { headers: [{ source: '**', headers }] } : {};
}

// CLI: node csp.mjs serve-config <output file>
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, output] = process.argv.slice(2);
  if (command !== 'serve-config' || !output) {
    console.error('Usage: node csp.mjs serve-config <output file>');
    process.exit(1);
  }
  writeFileSync(output, `${JSON.stringify(serveConfig(process.env), null, 2)}\n`);
  console.log(`CSP mode: ${cspMode(process.env)}`);
}
