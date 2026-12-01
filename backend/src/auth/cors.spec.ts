import { corsOptionsDelegate } from './cors';

describe('corsOptionsDelegate', () => {
  const previousEnv = { ...process.env };

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://mmu.example.org';
    process.env.OIDC_ALLOWED_REDIRECT_URIS =
      'https://other.example.org/auth/openId-callback';
    delete process.env.OIDC_REDIRECT_URI;
  });
  afterAll(() => (process.env = previousEnv));

  const optionsFor = (origin?: string) =>
    new Promise((resolve) =>
      corsOptionsDelegate({ headers: { origin } }, (_err, options) =>
        resolve(options),
      ),
    );

  it('lets the frontend origins send credentials', async () => {
    await expect(optionsFor('https://mmu.example.org')).resolves.toEqual({
      origin: 'https://mmu.example.org',
      credentials: true,
    });
    await expect(optionsFor('https://other.example.org')).resolves.toEqual({
      origin: 'https://other.example.org',
      credentials: true,
    });
  });

  it('keeps the default (any origin, no credentials) for other callers', async () => {
    await expect(optionsFor('https://evil.example.org')).resolves.toEqual({});
    await expect(optionsFor(undefined)).resolves.toEqual({});
  });
});
