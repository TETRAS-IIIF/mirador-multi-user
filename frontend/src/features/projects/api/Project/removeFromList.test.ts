import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeProjectFromList } from './removeProjectFromList.ts';
import { removeManifestFromList } from '../../../manifest/api/removeManifestFromList.ts';
import { deleteGroup } from '../../../user-group/api/deleteGroup.ts';

const fetchMock = vi.fn();

// A refused request must reach the caller, which then shows no success.
describe.each([
  ['removeProjectFromList', removeProjectFromList],
  ['removeManifestFromList', removeManifestFromList],
  ['deleteGroup', deleteGroup],
])('%s', (_name, call) => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('throws the status when refused', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: 'no' }), { status: 403 }),
    );
    await expect(call(3)).rejects.toMatchObject({ status: 403 });
  });

  it('resolves on success, even with an empty body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await expect(call(3)).resolves.toBeUndefined();
  });
});
