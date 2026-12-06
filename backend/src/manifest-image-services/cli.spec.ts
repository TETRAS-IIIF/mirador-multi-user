import { parseArgs, run, serverChecker } from './cli';
import { presentationVersion, uploadLocation } from './transform';

describe('manifest image services command', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  it('parses its options; dry run by default', () => {
    expect(parseArgs([])).toMatchObject({
      apply: false,
      rollback: false,
      only: [],
    });
    expect(
      parseArgs([
        '--apply',
        '--only',
        '3',
        '--only',
        '7',
        '--old-base-url',
        'http://old.example.org/',
        '--check-server-url',
        'http://cantaloupe:8182',
        '-v',
      ]),
    ).toMatchObject({
      apply: true,
      only: [3, 7],
      oldBaseUrls: ['http://old.example.org'],
      checkServer: true,
      checkServerUrl: 'http://cantaloupe:8182',
      verbose: true,
    });
    expect(() => parseArgs(['--only', 'x'])).toThrow();
    expect(() => parseArgs(['--dry-run', '--apply'])).toThrow();
    expect(() => parseArgs(['--nope'])).toThrow('Unknown option');
  });

  it('refuses to run without an image server URL, before opening the database', async () => {
    delete process.env.IIIF_IMAGE_SERVER_URL;
    process.env.CADDY_URL = 'https://files.example.org';
    const store = jest.fn();
    const lines: string[] = [];
    expect(await run(['--apply'], store, (l) => lines.push(l))).toBe(2);
    expect(store).not.toHaveBeenCalled();
    expect(lines[0]).toContain('IIIF_IMAGE_SERVER_URL is empty');
  });

  it('checks that info.json answers with the expected id and size', async () => {
    const info = {
      id: 'https://iiif.example.org/iiif/3/h1~a%20b.jpg',
      width: 40,
      height: 30,
    };
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: true, json: async () => info } as Response);
    const image = {
      ok: true,
      hash: 'h1',
      fileName: 'a b.jpg',
      width: 40,
      height: 30,
    };
    await serverChecker('https://iiif.example.org', '')(image);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://iiif.example.org/iiif/3/h1~a%20b.jpg/info.json',
    );
    await expect(
      serverChecker('https://other.example.org', '')(image),
    ).rejects.toThrow('base_uri');
    // Reached on an internal URL: the id is not compared.
    await serverChecker(
      'https://other.example.org',
      'http://cantaloupe:8182',
    )(image);
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://cantaloupe:8182/iiif/3/h1~a%20b.jpg/info.json',
    );
    await expect(
      serverChecker('https://iiif.example.org', '')({ ...image, width: 41 }),
    ).rejects.toThrow('40x30');
    fetchMock.mockResolvedValue({ ok: false, status: 404 } as Response);
    await expect(
      serverChecker('https://iiif.example.org', '')(image),
    ).rejects.toThrow('404');
  });
});

describe('uploadLocation', () => {
  const bases = ['https://files.example.org', 'http://localhost:9000'];
  it('finds the hash and decoded file name on any known base URL', () => {
    expect(
      uploadLocation('https://files.example.org/h1/a%20b.jpg', bases),
    ).toEqual({
      hash: 'h1',
      fileName: 'a b.jpg',
    });
    expect(
      uploadLocation('http://localhost:9000/h1/c.png#xywh=0,0,1,1', bases),
    ).toEqual({
      hash: 'h1',
      fileName: 'c.png',
    });
  });
  it('ignores other URLs and paths leaving the upload folder', () => {
    expect(uploadLocation('https://elsewhere.org/h1/a.jpg', bases)).toBeNull();
    expect(
      uploadLocation('https://files.example.org.evil.org/h1/a.jpg', bases),
    ).toBeNull();
    expect(uploadLocation('https://files.example.org/a.jpg', bases)).toBeNull();
    expect(
      uploadLocation('https://files.example.org/h1/x/a.jpg', bases),
    ).toBeNull();
    expect(
      uploadLocation('https://files.example.org/../a.jpg', bases),
    ).toBeNull();
    expect(
      uploadLocation('https://files.example.org/h1/..%2Fx.jpg', bases),
    ).toBeNull();
    expect(uploadLocation(undefined, bases)).toBeNull();
  });
});

describe('presentationVersion', () => {
  it('reads the IIIF Presentation version', () => {
    expect(
      presentationVersion({
        '@context': 'http://iiif.io/api/presentation/3/context.json',
      }),
    ).toBe(3);
    expect(
      presentationVersion({
        '@context': [
          'http://www.w3.org/ns/anno.jsonld',
          'http://iiif.io/api/presentation/2/context.json',
        ],
      }),
    ).toBe(2);
    expect(presentationVersion({ type: 'Manifest', items: [] })).toBe(3);
    expect(presentationVersion({ sequences: [] })).toBe(2);
    expect(presentationVersion({ hello: 1 })).toBeNull();
    expect(presentationVersion(null)).toBeNull();
  });
});
