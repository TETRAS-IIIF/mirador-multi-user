import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import storage from '../../../utils/storage.ts';
import { updatePreferredLanguage } from './updatePreferredLanguage.ts';

const fetchMock = vi.fn();

describe('updatePreferredLanguage', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    // localStorage differs between Node versions: spy on the store instead.
    vi.spyOn(storage, 'getToken').mockReturnValue('user-token');
    vi.spyOn(storage, 'clearToken').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(storage.getToken).mockRestore();
    vi.mocked(storage.clearToken).mockRestore();
  });

  it('keeps the session when the server cannot be reached', async () => {
    const offline = new TypeError('Failed to fetch');
    fetchMock.mockRejectedValue(offline);
    await expect(updatePreferredLanguage(1, 'fr')).rejects.toBe(offline);
    expect(storage.clearToken).not.toHaveBeenCalled();
  });

  it('throws the status when refused, session kept', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }));
    await expect(updatePreferredLanguage(1, 'fr')).rejects.toMatchObject({
      status: 500,
    });
    expect(storage.clearToken).not.toHaveBeenCalled();
  });
});
