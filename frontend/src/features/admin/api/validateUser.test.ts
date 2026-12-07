import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import storage from '../../../utils/storage.ts';
import { HttpError } from '../../../utils/errorMessage.ts';
import { validateUser } from './validateUser.ts';

const fetchMock = vi.fn();

describe('validateUser', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    // localStorage differs between Node versions: spy on the store instead.
    vi.spyOn(storage, 'getToken').mockReturnValue('admin-token');
    vi.spyOn(storage, 'clearToken').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(storage.getToken).mockRestore();
    vi.mocked(storage.clearToken).mockRestore();
  });

  it("keeps the admin's session after a validation", async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    await validateUser(4);
    expect(storage.clearToken).not.toHaveBeenCalled();
  });

  it('throws the status when refused, session kept', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 403 }));
    await expect(validateUser(4)).rejects.toMatchObject({ status: 403 });
    await expect(validateUser(4)).rejects.toBeInstanceOf(HttpError);
    expect(storage.clearToken).not.toHaveBeenCalled();
  });
});
