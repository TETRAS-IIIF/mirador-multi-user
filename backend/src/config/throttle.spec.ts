import { JwtService } from '@nestjs/jwt';
import {
  THROTTLE_DEFAULTS,
  throttleSettings,
  userOrIpTracker,
} from './throttle';

describe('throttleSettings', () => {
  it('has safe defaults', () => {
    expect(throttleSettings({})).toEqual({
      enabled: true,
      ...THROTTLE_DEFAULTS,
    });
  });

  it('reads the environment and ignores invalid values', () => {
    expect(
      throttleSettings({
        THROTTLE_ENABLED: 'false',
        THROTTLE_LIMIT: '1000',
        THROTTLE_TTL: 'abc',
        AUTH_THROTTLE_LIMIT: '-3',
        AUTH_THROTTLE_TTL: '900',
      }),
    ).toEqual({
      enabled: false,
      ttlSeconds: THROTTLE_DEFAULTS.ttlSeconds,
      limit: 1000,
      authTtlSeconds: 900,
      authLimit: THROTTLE_DEFAULTS.authLimit,
    });
  });
});

describe('userOrIpTracker', () => {
  const secret = 'tracker-secret';
  const sign = (s: string) => new JwtService().sign({ sub: 42 }, { secret: s });

  it('counts a signed-in user by id', () => {
    const req = {
      ip: '1.2.3.4',
      headers: { authorization: `Bearer ${sign(secret)}` },
    };
    expect(userOrIpTracker(req, secret)).toBe('user:42');
  });

  it('counts by address without a valid token', () => {
    expect(userOrIpTracker({ ip: '1.2.3.4', headers: {} }, secret)).toBe(
      'ip:1.2.3.4',
    );
    const forged = {
      ip: '1.2.3.4',
      headers: { authorization: `Bearer ${sign('other')}` },
    };
    expect(userOrIpTracker(forged, secret)).toBe('ip:1.2.3.4');
  });
});
