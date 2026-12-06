import {
  createImageToken,
  IMAGE_TOKEN_TTL_SECONDS,
  verifyImageToken,
} from './image-token';

describe('image tokens', () => {
  const SECRET = 'image-secret';
  const NOW = 1_800_000_000_000;

  it('verifies a token it signed, with user id and expiry', () => {
    const { token, expiresAt } = createImageToken(7, SECRET, NOW);
    expect(expiresAt).toBe(NOW / 1000 + IMAGE_TOKEN_TTL_SECONDS);
    expect(verifyImageToken(token, SECRET, NOW)).toEqual({
      sub: 7,
      exp: expiresAt,
    });
  });

  it('refuses an expired token', () => {
    const { token } = createImageToken(7, SECRET, NOW);
    const later = NOW + IMAGE_TOKEN_TTL_SECONDS * 1000;
    expect(verifyImageToken(token, SECRET, later - 1000)).not.toBeNull();
    expect(verifyImageToken(token, SECRET, later)).toBeNull();
  });

  it('refuses a token signed with another secret', () => {
    const { token } = createImageToken(7, 'other', NOW);
    expect(verifyImageToken(token, SECRET, NOW)).toBeNull();
  });

  it('refuses a token whose payload was changed', () => {
    const { token } = createImageToken(7, SECRET, NOW);
    const [v, , sig] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: 1, exp: NOW / 1000 + 60 }),
    ).toString('base64url');
    expect(verifyImageToken(`${v}.${forged}.${sig}`, SECRET, NOW)).toBeNull();
  });

  it('refuses malformed tokens and works only with a secret', () => {
    const { token } = createImageToken(7, SECRET, NOW);
    for (const bad of [undefined, '', 'abc', 'v1.a', `v2${token.slice(2)}`]) {
      expect(verifyImageToken(bad, SECRET, NOW)).toBeNull();
    }
    expect(verifyImageToken(token, '', NOW)).toBeNull();
    expect(() => createImageToken(7, '', NOW)).toThrow();
  });

  it('refuses a REST API JWT', () => {
    const jwtLike =
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjcsImV4cCI6OTk5OTk5OTk5OX0.c2ln';
    expect(verifyImageToken(jwtLike, SECRET, NOW)).toBeNull();
  });
});
