import { jwtExpiresIn } from './utils';

describe('jwtExpiresIn', () => {
  it('defaults to 24h', () => {
    expect(jwtExpiresIn(undefined)).toBe('24h');
    expect(jwtExpiresIn('')).toBe('24h');
  });

  it('reads seconds as a number and keeps units', () => {
    expect(jwtExpiresIn('3600')).toBe(3600);
    expect(jwtExpiresIn('8h')).toBe('8h');
    expect(jwtExpiresIn(' 7d ')).toBe('7d');
  });

  it('falls back to 24h on invalid values', () => {
    expect(jwtExpiresIn('two days')).toBe('24h');
    expect(jwtExpiresIn('0')).toBe('24h');
    expect(jwtExpiresIn('-5m')).toBe('24h');
  });
});
