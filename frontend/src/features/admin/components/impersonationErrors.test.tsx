import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { AdminUserActions } from './AdminUserActions';
import { Impersonate } from './Impersonate';

const navigate = vi.fn();
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual<typeof import('react-router-dom')>(
    'react-router-dom',
  )),
  useNavigate: () => navigate,
}));
vi.mock('react-i18next', async () => ({
  ...(await vi.importActual<typeof import('react-i18next')>('react-i18next')),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const fetchMock = vi.fn();
const answer = (status: number) =>
  new Response(JSON.stringify({ message: 'refused' }), { status });

describe('impersonation errors', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    navigate.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    act(() => toast.remove());
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('says why starting it failed, and Retry asks again', async () => {
    fetchMock.mockResolvedValue(answer(503));
    render(
      <>
        <Toaster />
        <AdminUserActions
          user={
            {
              id: 3,
              mail: 'u@example.org',
              isEmailConfirmed: false,
              termsValidatedAt: null,
              _isAdmin: false,
            } as never
          }
          isSelf={false}
          onChanged={vi.fn()}
          onDeleted={vi.fn()}
        />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'impersonate' }));
    expect(await screen.findByText('impersonateFailed')).toBeInTheDocument();
    expect(screen.getByText('requestError.server')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('reloads the users list once a user is validated', async () => {
    fetchMock.mockResolvedValue(answer(200));
    const onUserChanged = vi.fn();
    render(
      <>
        <Toaster />
        <AdminUserActions
          user={
            {
              id: 3,
              mail: 'u@example.org',
              isEmailConfirmed: false,
              termsValidatedAt: null,
              _isAdmin: false,
            } as never
          }
          isSelf={false}
          onChanged={onUserChanged}
          onDeleted={vi.fn()}
        />
      </>,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'validate_user' }),
    );
    await waitFor(() => expect(onUserChanged).toHaveBeenCalledTimes(1));
  });

  it('cannot validate a user already validated', () => {
    render(
      <AdminUserActions
        user={
          {
            id: 3,
            mail: 'u@example.org',
            isEmailConfirmed: true,
            termsValidatedAt: '2026-01-01',
            _isAdmin: false,
          } as never
        }
        isSelf={false}
        onChanged={vi.fn()}
        onDeleted={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'validate_user' }),
    ).toBeDisabled();
  });

  it('says the link failed, without Retry, when the token is refused', async () => {
    fetchMock.mockResolvedValue(answer(401));
    sessionStorage.setItem('impersonation_processing', 'true');
    window.history.replaceState(null, '', '/impersonate?token=abc&userId=3');
    render(
      <>
        <Toaster />
        <Impersonate />
      </>,
    );
    expect(
      await screen.findByText('impersonateLinkFailed'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'retry' })).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/');
    expect(sessionStorage.getItem('impersonation_processing')).toBeNull();
  });
});
