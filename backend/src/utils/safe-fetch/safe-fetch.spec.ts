import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { LookupAddress } from 'node:dns';

// The test server listens on 127.0.0.1. To exercise the whole path (lookup,
// connection, redirects) it must count as public here, unless a test says
// otherwise; every other address keeps the real rules (see ip-ranges.spec).
const loopback = { blocked: false };
jest.mock('./ip-ranges', () => {
  const actual = jest.requireActual('./ip-ranges');
  return {
    isBlockedAddress: (address: string) =>
      address === '127.0.0.1'
        ? loopback.blocked
        : actual.isBlockedAddress(address),
  };
});

import { checkUrl, safeFetch, SafeFetchError } from './safe-fetch';

/** Fake DNS: host name -> addresses. */
function fakeDns(table: Record<string, string[]>) {
  const calls: string[] = [];
  const resolve = (
    hostname: string,
    _options: { all: true },
    callback: (error: Error | null, addresses: LookupAddress[]) => void,
  ) => {
    calls.push(hostname);
    const addresses = table[hostname];
    if (!addresses) {
      callback(
        Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }),
        [],
      );
      return;
    }
    callback(
      null,
      addresses.map((address) => ({
        address,
        family: address.includes(':') ? 6 : 4,
      })),
    );
  };
  return { resolve, calls };
}

async function refusal(promise: Promise<unknown>): Promise<SafeFetchError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SafeFetchError);
    expect((error as Error).message).toBe('The URL could not be fetched.');
    return error as SafeFetchError;
  }
  throw new Error('expected a refusal');
}

describe('safeFetch', () => {
  let server: http.Server;
  let port: number;
  const manifest = {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: 'https://iiif.example.org/manifest.json',
    type: 'Manifest',
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const path = req.url ?? '/';
      if (path === '/manifest.json') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(manifest));
      } else if (path === '/image.jpg') {
        res.setHeader('content-type', 'image/jpeg');
        res.end(req.method === 'HEAD' ? undefined : Buffer.alloc(1000, 1));
      } else if (path === '/redirect-public') {
        res.writeHead(302, { location: '/manifest.json' });
        res.end();
      } else if (path === '/redirect-private-name') {
        res.writeHead(302, {
          location: `http://internal.example.org:${port}/manifest.json`,
        });
        res.end();
      } else if (path === '/redirect-metadata') {
        res.writeHead(301, {
          location: 'http://169.254.169.254/latest/meta-data/',
        });
        res.end();
      } else if (path === '/redirect-file') {
        res.writeHead(302, { location: 'file:///etc/passwd' });
        res.end();
      } else if (path === '/loop') {
        res.writeHead(302, { location: '/loop' });
        res.end();
      } else if (path === '/big') {
        res.end(Buffer.alloc(2048, 1));
      } else if (path === '/big-chunked') {
        res.write(Buffer.alloc(1024, 1));
        res.end(Buffer.alloc(1024, 1));
      } else if (path === '/slow') {
        // Never answers.
      } else {
        res.statusCode = 404;
        res.end('not found');
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  beforeEach(() => {
    loopback.blocked = false;
    delete process.env.URL_FETCH_ALLOWED_HOSTS;
  });

  const dns = () =>
    fakeDns({
      'iiif.example.org': ['127.0.0.1'],
      'internal.example.org': ['10.0.0.5'],
      'mixed.example.org': ['127.0.0.1', '192.168.1.10'],
      'metadata.example.org': ['169.254.169.254'],
      'mapped.example.org': ['::ffff:127.0.0.1'],
    });

  it('loads a public IIIF manifest', async () => {
    const response = await safeFetch(
      `http://iiif.example.org:${port}/manifest.json`,
      { resolve: dns().resolve },
    );
    expect(response.ok).toBe(true);
    expect(response.json()).toEqual(manifest);
  });

  it('loads a public image, with HEAD and GET', async () => {
    const { resolve } = dns();
    const head = await safeFetch(`http://iiif.example.org:${port}/image.jpg`, {
      method: 'HEAD',
      resolve,
    });
    expect(head.headers.get('content-type')).toBe('image/jpeg');
    const get = await safeFetch(`http://iiif.example.org:${port}/image.jpg`, {
      resolve,
    });
    expect(get.body.length).toBe(1000);
  });

  it('returns non-2xx responses as they are', async () => {
    const response = await safeFetch(
      `http://iiif.example.org:${port}/missing`,
      { resolve: dns().resolve },
    );
    expect(response.ok).toBe(false);
    expect(response.status).toBe(404);
  });

  it('follows a redirect to a public host and checks each hop', async () => {
    const { resolve, calls } = dns();
    const response = await safeFetch(
      `http://iiif.example.org:${port}/redirect-public`,
      { resolve },
    );
    expect(response.json()).toEqual(manifest);
    expect(response.url).toBe(`http://iiif.example.org:${port}/manifest.json`);
    // One resolution per hop, used for the connection itself.
    expect(calls).toEqual(['iiif.example.org', 'iiif.example.org']);
  });

  it.each([
    ['a name resolving to a private address', 'internal.example.org'],
    ['a name resolving to the metadata address', 'metadata.example.org'],
    ['a name with one private address among public ones', 'mixed.example.org'],
    ['a name resolving to an IPv4-mapped loopback', 'mapped.example.org'],
  ])('refuses %s', async (_label, host) => {
    loopback.blocked = host === 'mapped.example.org';
    const error = await refusal(
      safeFetch(`http://${host}:${port}/manifest.json`, {
        resolve: dns().resolve,
      }),
    );
    expect(error.reason).toBe('forbidden_destination');
  });

  it.each([
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://0x7f.0.0.1/',
    'http://2130706433/',
    'http://10.0.0.1:3306/',
    'http://localhost:3000/',
    'http://api.localhost/',
  ])('refuses the local or private URL %s before connecting', async (url) => {
    loopback.blocked = true;
    const { resolve, calls } = dns();
    const error = await refusal(safeFetch(url, { resolve }));
    expect(error.reason).toBe('forbidden_destination');
    expect(calls).toEqual([]);
  });

  it.each([
    'file:///etc/passwd',
    'ftp://iiif.example.org/manifest.json',
    'gopher://iiif.example.org/',
    'http://user:pass@iiif.example.org/',
    'not a url',
  ])('refuses %s', async (url) => {
    const error = await refusal(safeFetch(url, { resolve: dns().resolve }));
    expect(error.reason).toBe('invalid_url');
  });

  it('refuses a redirect to a name resolving to a private address', async () => {
    const error = await refusal(
      safeFetch(`http://iiif.example.org:${port}/redirect-private-name`, {
        resolve: dns().resolve,
      }),
    );
    expect(error.reason).toBe('forbidden_destination');
  });

  it('refuses a redirect to the metadata address', async () => {
    const error = await refusal(
      safeFetch(`http://iiif.example.org:${port}/redirect-metadata`, {
        resolve: dns().resolve,
      }),
    );
    expect(error.reason).toBe('forbidden_destination');
  });

  it('refuses a redirect to another protocol', async () => {
    const error = await refusal(
      safeFetch(`http://iiif.example.org:${port}/redirect-file`, {
        resolve: dns().resolve,
      }),
    );
    expect(error.reason).toBe('invalid_url');
  });

  it('stops after too many redirects', async () => {
    const error = await refusal(
      safeFetch(`http://iiif.example.org:${port}/loop`, {
        resolve: dns().resolve,
      }),
    );
    expect(error.reason).toBe('too_many_redirects');
  });

  it('refuses a body above the cap, declared or streamed', async () => {
    const { resolve } = dns();
    const declared = await refusal(
      safeFetch(`http://iiif.example.org:${port}/big`, {
        resolve,
        maxBytes: 1000,
      }),
    );
    expect(declared.reason).toBe('too_large');
    const streamed = await refusal(
      safeFetch(`http://iiif.example.org:${port}/big-chunked`, {
        resolve,
        maxBytes: 1500,
      }),
    );
    expect(streamed.reason).toBe('too_large');
  });

  it('times out', async () => {
    const error = await refusal(
      safeFetch(`http://iiif.example.org:${port}/slow`, {
        resolve: dns().resolve,
        timeoutMs: 200,
      }),
    );
    expect(error.reason).toBe('timeout');
  });

  it('reports DNS failures as a generic network error', async () => {
    const error = await refusal(
      safeFetch(`http://unknown.example.org:${port}/`, {
        resolve: dns().resolve,
      }),
    );
    expect(error.reason).toBe('network');
    expect(error.detail).toContain('ENOTFOUND');
  });

  it('keeps query strings out of the details', async () => {
    const error = await refusal(
      safeFetch(`http://internal.example.org:${port}/x?key=secret`, {
        resolve: dns().resolve,
      }),
    );
    expect(error.detail).not.toContain('secret');
  });

  describe('URL_FETCH_ALLOWED_HOSTS', () => {
    beforeEach(() => {
      loopback.blocked = true;
    });

    it('refuses an internal host that is not listed', async () => {
      const error = await refusal(
        safeFetch(`http://iiif.example.org:${port}/manifest.json`, {
          resolve: dns().resolve,
        }),
      );
      expect(error.reason).toBe('forbidden_destination');
    });

    it('allows a listed host, with or without its port', async () => {
      process.env.URL_FETCH_ALLOWED_HOSTS = ` other.example.org , IIIF.example.org:${port}`;
      const withPort = await safeFetch(
        `http://iiif.example.org:${port}/manifest.json`,
        { resolve: dns().resolve },
      );
      expect(withPort.json()).toEqual(manifest);

      process.env.URL_FETCH_ALLOWED_HOSTS = 'iiif.example.org';
      const withoutPort = await safeFetch(
        `http://iiif.example.org:${port}/manifest.json`,
        { resolve: dns().resolve },
      );
      expect(withoutPort.ok).toBe(true);
    });

    it('allows a listed IP literal', async () => {
      process.env.URL_FETCH_ALLOWED_HOSTS = '127.0.0.1';
      const response = await safeFetch(
        `http://127.0.0.1:${port}/manifest.json`,
      );
      expect(response.ok).toBe(true);
    });

    it('does not extend to a redirect to an unlisted host', async () => {
      process.env.URL_FETCH_ALLOWED_HOSTS = 'iiif.example.org';
      const error = await refusal(
        safeFetch(`http://iiif.example.org:${port}/redirect-metadata`, {
          resolve: dns().resolve,
        }),
      );
      expect(error.reason).toBe('forbidden_destination');
    });
  });

  it("allows the exact origin of CADDY_URL, MMU's own file server", async () => {
    loopback.blocked = true;
    const saved = process.env.CADDY_URL;
    process.env.CADDY_URL = `http://files.example.org:${port}`;
    try {
      const { resolve } = fakeDns({ 'files.example.org': ['127.0.0.1'] });
      const response = await safeFetch(
        `http://files.example.org:${port}/manifest.json`,
        { resolve },
      );
      expect(response.ok).toBe(true);
      // Another port of the same host is not the file server.
      const error = await refusal(
        safeFetch('http://files.example.org:3306/', { resolve }),
      );
      expect(error.reason).toBe('forbidden_destination');
    } finally {
      if (saved === undefined) delete process.env.CADDY_URL;
      else process.env.CADDY_URL = saved;
    }
  });

  it('lets code-defined trusted hosts reach the private network', async () => {
    loopback.blocked = true;
    const { resolve } = fakeDns({ caddy: ['127.0.0.1'] });
    const response = await safeFetch(`http://caddy:${port}/image.jpg`, {
      method: 'HEAD',
      trustedHost: 'caddy',
      resolve,
    });
    expect(response.ok).toBe(true);
  });
});

describe('checkUrl', () => {
  it('accepts public http and https URLs', () => {
    expect(checkUrl('https://iiif.example.org/a/manifest.json', []).host).toBe(
      'iiif.example.org',
    );
    expect(checkUrl('http://8.8.8.8/x', []).hostname).toBe('8.8.8.8');
  });
});
