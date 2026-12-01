import {
  ErrorNotificationThrottle,
  errorSignature,
  escapeHtml,
  REDACTED,
  redactSensitive,
  redactString,
  redactUrl,
} from './error-notification.utils';

const JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJtYWlsIjoiYUBiLmMifQ.c2lnbmF0dXJl';

describe('redactSensitive', () => {
  it('redacts credential fields at any depth, in objects and arrays', () => {
    const body = {
      name: 'Alice',
      password: 'hunter2',
      newPassword: 'n',
      oldPassword: 'o',
      confirmPassword: 'c',
      token: 't',
      resetToken: 'r',
      code: 'oidc-code',
      secret: 's',
      authorization: 'Bearer abc',
      apiKey: 'k',
      nested: {
        deeper: [{ PASSWORD: 'x', ok: 1 }, { client_secret: 'y' }],
      },
    };

    const redacted = redactSensitive(body) as any;

    expect(redacted).toEqual({
      name: 'Alice',
      password: REDACTED,
      newPassword: REDACTED,
      oldPassword: REDACTED,
      confirmPassword: REDACTED,
      token: REDACTED,
      resetToken: REDACTED,
      code: REDACTED,
      secret: REDACTED,
      authorization: REDACTED,
      apiKey: REDACTED,
      nested: {
        deeper: [{ PASSWORD: REDACTED, ok: 1 }, { client_secret: REDACTED }],
      },
    });
    expect(JSON.stringify(redacted)).not.toMatch(/hunter2|oidc-code|abc/);
  });

  it('does not mutate the request body', () => {
    const body = { password: 'hunter2', inner: { token: 't' } };
    redactSensitive(body);
    expect(body).toEqual({ password: 'hunter2', inner: { token: 't' } });
  });

  it('masks JSON web tokens found in non-sensitive fields', () => {
    const redacted = redactSensitive({ link: `/reset-password/${JWT}` });
    expect(redacted).toEqual({ link: `/reset-password/${REDACTED}` });
  });

  it('handles primitives, null, circular references and deep nesting', () => {
    expect(redactSensitive(undefined)).toBeUndefined();
    expect(redactSensitive(null)).toBeNull();
    expect(redactSensitive(3)).toBe(3);

    const circular: any = { a: 1 };
    circular.self = circular;
    expect(redactSensitive(circular)).toEqual({ a: 1, self: '[circular]' });

    let deep: any = { password: 'p' };
    for (let i = 0; i < 20; i++) deep = { child: deep };
    expect(JSON.stringify(redactSensitive(deep))).not.toContain('"p"');
  });

  it('truncates very long strings and arrays', () => {
    const redacted = redactSensitive({
      text: 'x'.repeat(5000),
      list: Array.from({ length: 200 }, (_, i) => i),
    }) as any;
    expect(redacted.text.length).toBeLessThan(1100);
    expect(redacted.list.length).toBe(51);
  });
});

describe('redactString', () => {
  it('masks bearer credentials and JWTs inside free text', () => {
    expect(redactString(`Bearer ${JWT}`)).not.toContain('eyJ');
    expect(redactString('Authorization: Basic dXNlcjpwYXNz')).toBe(
      `Authorization: Basic ${REDACTED}`,
    );
  });
});

describe('redactUrl', () => {
  it('masks sensitive query parameters and keeps the others', () => {
    const url = redactUrl('/auth/callback?code=abc&state=xyz&token=t');
    expect(url).toContain('state=xyz');
    expect(url).not.toContain('abc');
    expect(url).not.toMatch(/token=t(&|$)/);
  });

  it('masks a JWT in the path', () => {
    expect(redactUrl(`/email-confirmation/${JWT}`)).toBe(
      `/email-confirmation/${REDACTED}`,
    );
  });
});

describe('escapeHtml', () => {
  it('escapes markup', () => {
    expect(escapeHtml('<img src=x onerror="a">')).toBe(
      '&lt;img src=x onerror=&quot;a&quot;&gt;',
    );
  });
});

describe('errorSignature', () => {
  it('groups errors that only differ by ids or query string', () => {
    expect(errorSignature('GET', '/project/12?x=1', 'Project 12 missing')).toBe(
      errorSignature('GET', '/project/345', 'Project 345 missing'),
    );
    expect(errorSignature('GET', '/project/12', 'a')).not.toBe(
      errorSignature('POST', '/project/12', 'a'),
    );
  });
});

describe('ErrorNotificationThrottle', () => {
  const MINUTE = 60 * 1000;
  let now: number;
  const makeThrottle = (maxPerHour = 100) =>
    new ErrorNotificationThrottle({
      dedupWindowMs: 15 * MINUTE,
      maxPerHour,
      now: () => now,
    });

  beforeEach(() => {
    now = 1_000_000_000;
  });

  it('sends the same signature at most once per window, then reports skipped ones', () => {
    const throttle = makeThrottle();
    expect(throttle.check('a').send).toBe(true);
    for (let i = 0; i < 50; i++) {
      expect(throttle.check('a').send).toBe(false);
    }
    expect(throttle.check('b').send).toBe(true);

    now += 15 * MINUTE;
    expect(throttle.check('a')).toEqual({
      send: true,
      suppressedSinceLast: 50,
    });
    expect(throttle.check('a').send).toBe(false);
  });

  it('caps the number of mails per rolling hour, all signatures together', () => {
    const throttle = makeThrottle(3);
    const sent = Array.from({ length: 10 }, (_, i) =>
      throttle.check(`s${i}`),
    ).filter((decision) => decision.send).length;
    expect(sent).toBe(3);

    now += 59 * MINUTE;
    expect(throttle.check('new').send).toBe(false);
    now += 2 * MINUTE;
    expect(throttle.check('new').send).toBe(true);
  });

  it('bounds the number of remembered signatures', () => {
    const throttle = new ErrorNotificationThrottle({
      dedupWindowMs: 15 * MINUTE,
      maxPerHour: 100_000,
      maxTrackedSignatures: 10,
      now: () => now,
    });
    for (let i = 0; i < 1000; i++) throttle.check(`sig-${i}`);
    expect((throttle as any).lastSent.size).toBeLessThanOrEqual(10);
  });
});
