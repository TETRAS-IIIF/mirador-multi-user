import {
  CheckOptions,
  Fetcher,
  checkLink,
  corsAllows,
  looksLikeIiifManifest,
} from './link-checker';
import {
  SafeFetchError,
  SafeFetchResponse,
} from '../utils/safe-fetch/safe-fetch';
import { mediaTypes } from '../enum/mediaTypes';

const FRONT = 'https://mmu.example.org';

const fake = (impl: Fetcher) =>
  jest.fn<Promise<SafeFetchResponse>, Parameters<Fetcher>>(impl);

function response(
  status: number,
  body: unknown = '',
  headers: Record<string, string> = {},
  url = 'https://remote.example.org/x',
): SafeFetchResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: new Headers(headers),
    body: Buffer.from(text),
    text: () => text,
    json: () => JSON.parse(text),
  };
}

const MANIFEST = {
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: 'https://remote.example.org/m.json',
  type: 'Manifest',
};
const CORS = { 'access-control-allow-origin': '*' };

function options(
  fetcher: Fetcher,
  extra: Partial<CheckOptions> = {},
): CheckOptions {
  return {
    frontendOrigin: FRONT,
    attempts: 3,
    backoffMs: () => 0,
    fetcher,
    sleep: async () => undefined,
    ...extra,
  };
}

const manifest = { resource: 'manifest' } as const;
const media = (mediaType: mediaTypes) =>
  ({ resource: 'media', mediaType }) as const;

describe('checkLink: manifests', () => {
  it('ok: IIIF JSON with CORS', async () => {
    const fetcher = fake(async () => response(200, MANIFEST, CORS));
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(fetcher),
    );
    expect(result).toEqual({ problem: null, httpStatus: 200, detail: null });
    // Sent with MMU's origin, as the browser would.
    expect(fetcher.mock.calls[0][1]!.headers!.origin).toBe(FRONT);
  });

  it('accepts a v2 manifest and a collection', () => {
    expect(
      looksLikeIiifManifest({ '@context': 'x', '@type': 'sc:Manifest' }),
    ).toBe(true);
    expect(looksLikeIiifManifest({ '@context': 'x', type: 'Collection' })).toBe(
      true,
    );
    expect(looksLikeIiifManifest({ type: 'Manifest' })).toBe(false);
    expect(looksLikeIiifManifest([])).toBe(false);
  });

  it('cors_blocked: content fine, no Access-Control-Allow-Origin', async () => {
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(async () => response(200, MANIFEST)),
    );
    expect(result.problem).toBe('cors_blocked');
  });

  it('cors_blocked: another origin allowed', async () => {
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(async () =>
        response(200, MANIFEST, {
          'access-control-allow-origin': 'https://other.example.org',
        }),
      ),
    );
    expect(result.problem).toBe('cors_blocked');
  });

  it('accepts MMU origin, with or without a trailing slash', () => {
    expect(
      corsAllows(
        new Headers({ 'access-control-allow-origin': `${FRONT}/` }),
        FRONT,
      ),
    ).toBe(true);
  });

  it('no CORS check without FRONTEND_URL', async () => {
    const result = await checkLink(
      'http://remote.example.org/m.json',
      manifest,
      options(async () => response(200, MANIFEST), { frontendOrigin: null }),
    );
    expect(result.problem).toBeNull();
  });

  it('mixed_content: http manifest on an https MMU', async () => {
    const result = await checkLink(
      'http://remote.example.org/m.json',
      manifest,
      options(async () => response(200, MANIFEST, CORS)),
    );
    expect(result.problem).toBe('mixed_content');
  });

  it('invalid: HTML page', async () => {
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(async () => response(200, '<html>moved</html>', CORS)),
    );
    expect(result.problem).toBe('invalid');
  });

  it('invalid: JSON that is not a manifest', async () => {
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(async () => response(200, { error: 'gone' }, CORS)),
    );
    expect(result.problem).toBe('invalid');
  });

  it('http_error 404 is final: no retry', async () => {
    const fetcher = fake(async () => response(404));
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(fetcher),
    );
    expect(result).toMatchObject({ problem: 'http_error', httpStatus: 404 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('retries a 503 then succeeds', async () => {
    const fetcher = jest
      .fn<Promise<SafeFetchResponse>, Parameters<Fetcher>>()
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(200, MANIFEST, CORS));
    const sleep = jest.fn<Promise<void>, [number]>(async () => undefined);
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(fetcher, { sleep, backoffMs: (n) => n * 1000 }),
    );
    expect(result.problem).toBeNull();
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it('unreachable after every attempt', async () => {
    const fetcher = fake(async () => {
      throw new SafeFetchError('timeout', 'did not answer');
    });
    const result = await checkLink(
      'https://remote.example.org/m.json',
      manifest,
      options(fetcher),
    );
    expect(result.problem).toBe('unreachable');
    expect(result.detail).toContain('timeout');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('a refused destination is unreachable', async () => {
    const result = await checkLink(
      'https://10.0.0.1/m.json',
      manifest,
      options(async () => {
        throw new SafeFetchError('forbidden_destination', 'private');
      }),
    );
    expect(result.problem).toBe('unreachable');
  });
});

describe('checkLink: media', () => {
  it('image: HEAD with an image type', async () => {
    const fetcher = fake(async () =>
      response(200, '', { 'content-type': 'image/jpeg' }),
    );
    const result = await checkLink(
      'http://remote.example.org/a.jpg',
      media(mediaTypes.IMAGE),
      options(fetcher),
    );
    // No CORS nor mixed content check for plain files.
    expect(result.problem).toBeNull();
    expect(fetcher.mock.calls[0][1]!.method).toBe('HEAD');
  });

  it('image: falls back to a ranged GET when HEAD is refused', async () => {
    const fetcher = jest
      .fn<Promise<SafeFetchResponse>, Parameters<Fetcher>>()
      .mockResolvedValueOnce(response(405))
      .mockResolvedValueOnce(
        response(206, 'x', { 'content-type': 'image/png' }),
      );
    const result = await checkLink(
      'https://remote.example.org/a.png',
      media(mediaTypes.IMAGE),
      options(fetcher),
    );
    expect(result.problem).toBeNull();
    expect(fetcher.mock.calls[1][1]!.headers!.range).toBe('bytes=0-0');
  });

  it('image: an HTML page instead of the image is invalid', async () => {
    const result = await checkLink(
      'https://remote.example.org/a.png',
      media(mediaTypes.IMAGE),
      options(async () => response(200, '', { 'content-type': 'text/html' })),
    );
    expect(result.problem).toBe('invalid');
  });

  it('video file: 404', async () => {
    const result = await checkLink(
      'https://remote.example.org/v.mp4',
      media(mediaTypes.VIDEO),
      options(async () => response(404)),
    );
    expect(result).toMatchObject({ problem: 'http_error', httpStatus: 404 });
  });

  it('YouTube: asks oEmbed', async () => {
    const fetcher = fake(async () => response(404));
    const result = await checkLink(
      'https://www.youtube.com/watch?v=abc123',
      media(mediaTypes.VIDEO),
      options(fetcher),
    );
    expect(fetcher.mock.calls[0][0]).toBe(
      'https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc123',
    );
    expect(result).toMatchObject({ problem: 'http_error', httpStatus: 404 });
  });

  it('PeerTube: asks the instance API', async () => {
    const fetcher = fake(async () => response(200, { id: 1 }));
    const result = await checkLink(
      'https://tube.example.org/w/kkGMgK9ZtnKfYAgnEtQxbv',
      media(mediaTypes.VIDEO),
      options(fetcher),
    );
    expect(fetcher.mock.calls[0][0]).toBe(
      'https://tube.example.org/api/v1/videos/kkGMgK9ZtnKfYAgnEtQxbv',
    );
    expect(result.problem).toBeNull();
  });

  it('other: any 2xx is ok', async () => {
    const result = await checkLink(
      'https://remote.example.org/doc.pdf',
      media(mediaTypes.OTHER),
      options(async () =>
        response(200, '', { 'content-type': 'application/pdf' }),
      ),
    );
    expect(result.problem).toBeNull();
  });
});
