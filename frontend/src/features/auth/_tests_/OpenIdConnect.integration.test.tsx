import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { waitFor } from '@testing-library/react';

import { renderWithProviders } from '../../../test/test-utils';
import { OpenIdConnect } from '../components/OpenIdConnect';
import { OIDC_LOGIN_RESTART_KEY } from '../utils/oidcLoginRestart';

const navigateMock = vi.fn();
const startOidcLoginMock = vi.fn();

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));

vi.mock('../../../utils/utils.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/utils.ts')>()),
  startOidcLogin: () => startOidcLoginMock(),
}));

const respond = (status: number, body: object) =>
  vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });

const renderCallback = (search: string) => {
  window.history.replaceState({}, '', `/auth/openId-callback${search}`);
  renderWithProviders(
    <MemoryRouter>
      <OpenIdConnect />
    </MemoryRouter>,
  );
};

describe('OpenIdConnect callback page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends code, state and iss with the login cookie, then opens the app', async () => {
    const fetchMock = respond(201, { access_token: 'jwt' });
    vi.stubGlobal('fetch', fetchMock);
    sessionStorage.setItem(OIDC_LOGIN_RESTART_KEY, String(Date.now()));

    renderCallback('?code=c1&state=s1&iss=https%3A%2F%2Fidp');

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith('/app/my-projects'),
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/auth\/openid-exchange$/);
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body)).toEqual({
      code: 'c1',
      state: 's1',
      iss: 'https://idp',
    });
    expect(sessionStorage.getItem(OIDC_LOGIN_RESTART_KEY)).toBeNull();
    expect(startOidcLoginMock).not.toHaveBeenCalled();
  });

  it('restarts the login once when the backend answers login_required', async () => {
    vi.stubGlobal('fetch', respond(401, { error: 'login_required' }));

    renderCallback('?code=c1');

    await waitFor(() => expect(startOidcLoginMock).toHaveBeenCalledTimes(1));
    expect(navigateMock).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(OIDC_LOGIN_RESTART_KEY)).not.toBeNull();
  });

  it('does not loop: a second login_required in a row goes back to the login page', async () => {
    vi.stubGlobal('fetch', respond(401, { error: 'login_required' }));
    sessionStorage.setItem(OIDC_LOGIN_RESTART_KEY, String(Date.now()));

    renderCallback('?code=c1&state=s1');

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/login'));
    expect(startOidcLoginMock).not.toHaveBeenCalled();
  });

  it('does not restart on other errors (e.g. 403 unverified email)', async () => {
    vi.stubGlobal('fetch', respond(403, { message: 'not verified' }));

    renderCallback('?code=c1&state=s1');

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/login'));
    expect(startOidcLoginMock).not.toHaveBeenCalled();
  });

  it('goes to the login page when the provider sent no code', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderCallback('?error=login_required');

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/login'));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
