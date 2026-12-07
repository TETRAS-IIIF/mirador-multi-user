import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import storage from '../../../utils/storage.ts';
import { updatePreferredLanguage } from './updatePreferredLanguage.ts';

const fetchMock = vi.fn();

describe('updatePreferredLanguage', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    storage.setToken('user-token');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    storage.clearToken();
  });

  it('keeps the session when the server cannot be reached', async () => {
    const offline = new TypeError('Failed to fetch');
    fetchMock.mockRejectedValue(offline);
    await expect(updatePreferredLanguage(1, 'fr')).rejects.toBe(offline);
    expect(storage.getToken()).toBe('user-token');
  });

  it('throws the status when refused, session kept', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }));
    await expect(updatePreferredLanguage(1, 'fr')).rejects.toMatchObject({
      status: 500,
    });
    expect(storage.getToken()).toBe('user-token');
  });
});
