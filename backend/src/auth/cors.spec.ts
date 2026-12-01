import { withCredentialedFrontend } from './cors';

describe('withCredentialedFrontend', () => {
  const env = {
    FRONTEND_URL: 'https://mmu.example.org',
    OIDC_ALLOWED_REDIRECT_URIS:
      'https://other.example.org/auth/openId-callback',
  } as NodeJS.ProcessEnv;
  const base = { origin: ['https://mmu.example.org'] };

  const optionsFor = (origin?: string) =>
    new Promise((resolve) =>
      withCredentialedFrontend(base, env)(
        { headers: { origin } },
        (_err, options) => resolve(options),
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

  it('keeps the base options for other callers', async () => {
    await expect(optionsFor('https://evil.example.org')).resolves.toBe(base);
    await expect(optionsFor(undefined)).resolves.toBe(base);
  });
});
