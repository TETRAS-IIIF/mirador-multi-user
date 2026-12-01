import {
  decodeOidcLoginChecks,
  encodeOidcLoginChecks,
  oidcLoginCookieName,
  oidcLoginCookieOptions,
  readCookie,
} from './oidc-login-cookie';

describe('oidc-login-cookie', () => {
  const checks = {
    state: 's',
    nonce: 'n',
    code_verifier: 'v',
    redirect_uri: 'https://mmu.example.org/auth/openId-callback',
  };

  it('round-trips the checks and refuses incomplete or malformed values', () => {
    expect(decodeOidcLoginChecks(encodeOidcLoginChecks(checks))).toEqual(
      checks,
    );
    expect(decodeOidcLoginChecks(undefined)).toBeNull();
    expect(decodeOidcLoginChecks('')).toBeNull();
    expect(decodeOidcLoginChecks('not-json')).toBeNull();
    expect(
      decodeOidcLoginChecks(encodeOidcLoginChecks({ ...checks, nonce: '' })),
    ).toBeNull();
    expect(
      decodeOidcLoginChecks(
        Buffer.from(JSON.stringify({ state: 's' })).toString('base64url'),
      ),
    ).toBeNull();
  });

  it('is a plain Lax cookie over HTTP and a Secure __Host- cookie over HTTPS', () => {
    const http = { BACKEND_URL: 'http://localhost:3000' };
    expect(oidcLoginCookieName(http)).toBe('mmu_oidc_login');
    expect(oidcLoginCookieOptions(http)).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 600000,
    });
    const https = { BACKEND_URL: 'https://mmu-backend.example.org' };
    expect(oidcLoginCookieName(https)).toBe('__Host-mmu_oidc_login');
    expect(oidcLoginCookieOptions(https).secure).toBe(true);
  });

  it('is SameSite=None and Secure only when asked', () => {
    const env = {
      BACKEND_URL: 'https://mmu-backend.example.org',
      OIDC_LOGIN_COOKIE_SAMESITE: 'none',
    };
    expect(oidcLoginCookieOptions(env)).toMatchObject({
      sameSite: 'none',
      secure: true,
    });
    expect(
      oidcLoginCookieOptions({ OIDC_LOGIN_COOKIE_SAMESITE: 'strict' }).sameSite,
    ).toBe('lax');
  });

  it('reads one cookie from a Cookie header', () => {
    expect(readCookie('a=1; mmu_oidc_login=xyz; b=2', 'mmu_oidc_login')).toBe(
      'xyz',
    );
    expect(readCookie('x_mmu_oidc_login=1', 'mmu_oidc_login')).toBeUndefined();
    expect(readCookie(undefined, 'mmu_oidc_login')).toBeUndefined();
  });
});
