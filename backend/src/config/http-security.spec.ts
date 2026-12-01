import {
  corsOptions,
  corsOrigins,
  swaggerEnabled,
  trustProxy,
} from './http-security';

const allows = (env: Record<string, string>, origin: string | undefined) =>
  new Promise<boolean>((resolve, reject) => {
    const { origin: check } = corsOptions(env);
    if (typeof check !== 'function') return resolve(check === '*');
    check(origin, (err, allowed) => (err ? reject(err) : resolve(!!allowed)));
  });

describe('corsOrigins', () => {
  it('allows the frontend and the extra origins', () => {
    expect(
      corsOrigins({
        FRONTEND_URL: 'https://mmu.example.org/',
        API_CORS_ORIGINS: ' https://other.example.org , ',
      }),
    ).toEqual(['https://mmu.example.org', 'https://other.example.org']);
  });

  it('accepts every origin only when configured with *', () => {
    expect(
      corsOrigins({ FRONTEND_URL: 'https://a', API_CORS_ORIGINS: '*' }),
    ).toBe('*');
    expect(corsOptions({ API_CORS_ORIGINS: '*' })).toEqual({ origin: '*' });
  });

  it('refuses other origins and lets calls without Origin through', async () => {
    const env = { FRONTEND_URL: 'https://mmu.example.org' };
    await expect(allows(env, 'https://mmu.example.org')).resolves.toBe(true);
    await expect(allows(env, 'https://evil.example.com')).resolves.toBe(false);
    await expect(allows(env, undefined)).resolves.toBe(true);
  });
});

describe('trustProxy', () => {
  it('trusts one hop by default (Traefik)', () => {
    expect(trustProxy({})).toBe(1);
  });
  it('reads booleans, hop counts and address lists', () => {
    expect(trustProxy({ TRUST_PROXY: 'false' })).toBe(false);
    expect(trustProxy({ TRUST_PROXY: '0' })).toBe(0);
    expect(trustProxy({ TRUST_PROXY: '2' })).toBe(2);
    expect(trustProxy({ TRUST_PROXY: 'loopback' })).toBe('loopback');
  });
});

describe('swaggerEnabled', () => {
  it('is on outside production and off in production', () => {
    expect(swaggerEnabled({})).toBe(true);
    expect(swaggerEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(swaggerEnabled({ NODE_ENV: 'production' })).toBe(false);
  });
  it('follows SWAGGER_ENABLED when set', () => {
    expect(
      swaggerEnabled({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }),
    ).toBe(true);
    expect(swaggerEnabled({ SWAGGER_ENABLED: 'false' })).toBe(false);
  });
});
