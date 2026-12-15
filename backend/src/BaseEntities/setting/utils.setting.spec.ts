/** The image server lines of the admin's read-only settings. */
describe('unMutableSettings: IIIF image server', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  // The map is built when the module loads: load it again per environment.
  const load = (env: Record<string, string | undefined>) => {
    process.env = { ...saved, ...env };
    for (const [key, value] of Object.entries(env))
      if (value === undefined) delete process.env[key];
    let map: Map<string, string | undefined> = new Map();
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      map = require('./utils.setting').unMutableSettings;
    });
    return map;
  };

  it('is empty and off without the Cantaloupe layer (images from Caddy)', () => {
    const map = load({
      IIIF_IMAGE_SERVER_URL: undefined,
      IIIF_IMAGE_AUTH: undefined,
    });
    expect(map.get('IIIF_IMAGE_SERVER')).toBe('');
    expect(map.get('IIIF_IMAGE_AUTH')).toBe('off');
  });

  it("gives the image server's URL, without trailing slash", () => {
    const map = load({ IIIF_IMAGE_SERVER_URL: 'https://iiif.example.org/' });
    expect(map.get('IIIF_IMAGE_SERVER')).toBe('https://iiif.example.org');
  });

  it('is "on" only for IIIF_IMAGE_AUTH=on, as Cantaloupe reads it', () => {
    expect(load({ IIIF_IMAGE_AUTH: ' ON ' }).get('IIIF_IMAGE_AUTH')).toBe('on');
    expect(load({ IIIF_IMAGE_AUTH: 'true' }).get('IIIF_IMAGE_AUTH')).toBe(
      'off',
    );
  });

  it('shows no image server secret', () => {
    const map = load({
      IIIF_IMAGE_TOKEN_SECRET: 'token-secret-value',
      IIIF_IMAGE_INTERNAL_SECRET: 'internal-secret-value',
    });
    const values = [...map.values()].join(' ');
    expect(values).not.toContain('token-secret-value');
    expect(values).not.toContain('internal-secret-value');
  });
});

/** The publishing switches: env vars give only the first value. */
describe('requiredSettings: publishing and Explore', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  const load = (env: Record<string, string | undefined>) => {
    process.env = { ...saved };
    for (const [key, value] of Object.entries(env))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    let settings: Record<string, string | undefined> = {};
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      settings = require('./utils.setting').requiredSettings;
    });
    return settings;
  };

  it("keeps today's behaviour by default: publishing on, Explore off", () => {
    const settings = load({
      ALLOW_PUBLISH: undefined,
      EXPLORE_ENABLED: undefined,
    });
    expect(settings.ALLOW_PUBLISH).toBe('true');
    expect(settings.EXPLORE_ENABLED).toBe('false');
  });

  it('takes the first values from the environment', () => {
    const settings = load({ ALLOW_PUBLISH: 'false', EXPLORE_ENABLED: 'true' });
    expect(settings.ALLOW_PUBLISH).toBe('false');
    expect(settings.EXPLORE_ENABLED).toBe('true');
  });

  it('lets anyone read both switches', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { publicMutableSettingKeys } = require('./utils.setting');
    expect(publicMutableSettingKeys).toEqual(
      expect.arrayContaining(['ALLOW_PUBLISH', 'EXPLORE_ENABLED']),
    );
  });
});
