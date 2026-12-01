import { describe, expect, it } from 'vitest';
import {
  buildCsp,
  cspHeaderName,
  cspHeaders,
  cspMode,
  serveConfig,
} from '../../csp.mjs';

const prodEnv = {
  VITE_BACKEND_URL: 'https://api.example.org',
  VITE_CADDY_URL: 'https://files.example.org',
  VITE_ASSISTANT_URL: 'https://assistant.example.org',
  VITE_OIDC_ISSUER: 'https://sso.example.org/realms/mmu',
};

const directive = (policy: string, name: string) =>
  policy
    .split('; ')
    .find((part) => part.startsWith(`${name} `))
    ?.split(' ')
    .slice(1);

describe('csp mode', () => {
  it('defaults to report-only, also for unknown values', () => {
    expect(cspMode({})).toBe('report-only');
    expect(cspMode({ CSP_MODE: 'nonsense' })).toBe('report-only');
    expect(cspHeaderName({})).toBe('Content-Security-Policy-Report-Only');
  });

  it('enforces or turns off on demand', () => {
    expect(cspHeaderName({ CSP_MODE: 'enforce' })).toBe(
      'Content-Security-Policy',
    );
    expect(cspHeaderName({ CSP_MODE: ' OFF ' })).toBeNull();
    expect(cspHeaders({ CSP_MODE: 'off' })).toEqual({});
    expect(serveConfig({ CSP_MODE: 'off' })).toEqual({});
  });
});

describe('buildCsp', () => {
  it('builds a production policy without inline or eval scripts', () => {
    const policy = buildCsp(prodEnv);
    expect(directive(policy, 'default-src')).toEqual(["'self'"]);
    const scripts = directive(policy, 'script-src')!;
    expect(scripts).toContain("'self'");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(directive(policy, 'object-src')).toEqual(["'none'"]);
    expect(directive(policy, 'base-uri')).toEqual(["'self'"]);
    expect(directive(policy, 'worker-src')).toEqual(["'self'", 'blob:', 'data:']);
    expect(directive(policy, 'style-src')).toContain("'unsafe-inline'");
  });

  it('allows any https IIIF host, and http only for http instances', () => {
    const policy = buildCsp(prodEnv);
    for (const name of ['img-src', 'media-src', 'connect-src', 'frame-src']) {
      expect(directive(policy, name)).toContain('https:');
      expect(directive(policy, name)).not.toContain('http:');
    }
    const local = buildCsp({ VITE_BACKEND_URL: 'http://localhost:3000' });
    expect(directive(local, 'img-src')).toContain('http:');
  });

  it('adds the dev server needs only in dev', () => {
    const policy = buildCsp(prodEnv, { dev: true });
    expect(directive(policy, 'script-src')).toContain("'unsafe-inline'");
    expect(directive(policy, 'connect-src')).toEqual(
      expect.arrayContaining(['ws:', 'wss:']),
    );
    expect(directive(buildCsp(prodEnv), 'connect-src')).not.toContain('ws:');
  });

  it('keeps embeds allowed by default and makes frame-ancestors configurable', () => {
    expect(directive(buildCsp(prodEnv), 'frame-ancestors')).toEqual(['*']);
    const policy = buildCsp({
      ...prodEnv,
      CSP_FRAME_ANCESTORS: "'self' https://partner.example.org",
    });
    expect(directive(policy, 'frame-ancestors')).toEqual([
      "'self'",
      'https://partner.example.org',
    ]);
  });

  it('adds extra sources and the report URI', () => {
    const policy = buildCsp({
      ...prodEnv,
      CSP_EXTRA_SOURCES: 'wss://live.example.org',
      CSP_SCRIPT_SRC_EXTRA: 'https://player.example.org',
      CSP_REPORT_URI: 'https://reports.example.org/csp',
    });
    expect(directive(policy, 'connect-src')).toContain('wss://live.example.org');
    expect(directive(policy, 'script-src')).toContain(
      'https://player.example.org',
    );
    expect(policy.endsWith('; report-uri https://reports.example.org/csp')).toBe(
      true,
    );
  });

  it('writes a serve.json header rule for every path', () => {
    expect(serveConfig(prodEnv)).toEqual({
      headers: [
        {
          source: '**',
          headers: [
            {
              key: 'Content-Security-Policy-Report-Only',
              value: buildCsp(prodEnv),
            },
          ],
        },
      ],
    });
  });
});
