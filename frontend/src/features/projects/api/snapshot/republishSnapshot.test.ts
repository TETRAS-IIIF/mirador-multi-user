import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { republishSnapshot } from './republishSnapshot.ts';
import { HttpError } from '../../../../utils/errorMessage.ts';

const fetchMock = vi.fn();

describe('republishSnapshot', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('posts the snapshot and project ids and returns the snapshot', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 5, hash: 'abc' }), { status: 200 }),
    );
    const snapshot = await republishSnapshot({ snapshotId: 5, projectId: 7 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/link-group-project\/snapshot\/republish$/);
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.headers.Authorization).toMatch(/^Bearer /);
    expect(JSON.parse(init.body)).toEqual({ snapshotId: 5, projectId: 7 });
    expect(snapshot).toEqual({ id: 5, hash: 'abc' });
  });

  it.each([403, 404, 409, 413])(
    'throws an HttpError carrying the status %i',
    async (status) => {
      fetchMock.mockResolvedValue(new Response('{}', { status }));
      const error = await republishSnapshot({
        snapshotId: 5,
        projectId: 7,
      }).catch((e) => e);
      expect(error).toBeInstanceOf(HttpError);
      expect(error.status).toBe(status);
    },
  );
});
