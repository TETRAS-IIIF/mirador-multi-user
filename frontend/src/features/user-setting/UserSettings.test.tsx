import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { renderWithProviders } from '../../test/test-utils';
import { UserSettings } from './UserSettings';
import { User } from '../auth/types/types';
import storage from '../../utils/storage';

const settings = vi.hoisted(() => ({ classic: 'true', oidc: 'false' }));
vi.mock('../../utils/customHooks/useAdminSettings', () => ({
  useAdminSettings: () => ({
    data: {
      mutableSettings: [
        { id: 1, key: 'CLASSIC_AUTHENTICATION', value: settings.classic },
        { id: 2, key: 'OPENID_CONNECTION', value: settings.oidc },
      ],
      unMutableSettings: [],
    },
    isLoading: false,
  }),
}));

const deleteAccount = vi.hoisted(() => vi.fn());
vi.mock('../auth/api/deleteAccount', () => ({ deleteAccount }));

const user: User = {
  access_token: '',
  id: 7,
  mail: 'ada@example.org',
  name: 'Ada',
  userGroups: [],
  _isAdmin: false,
  isEmailConfirmed: true,
  lastConnectedAt: new Date('2026-01-02'),
  createdAt: new Date('2025-03-04'),
  preferredLanguage: 'en',
  termsValidatedAt: new Date('2025-03-04'),
  loginCounter: 3,
};

const Url = () => <span data-testid="url">{useLocation().pathname}</span>;

const renderAt = (path: string, u: User = user) =>
  renderWithProviders(
    <MemoryRouter initialEntries={[path]}>
      <Url />
      <UserSettings user={u} />
    </MemoryRouter>,
  );

describe('UserSettings', () => {
  beforeEach(() => {
    settings.classic = 'true';
    settings.oidc = 'false';
    deleteAccount.mockReset();
    vi.restoreAllMocks();
  });

  it('opens the profile tab by default, with the user name and email', () => {
    renderAt('/app/settings');
    expect(screen.getByDisplayValue('Ada')).toBeInTheDocument();
    expect(screen.getByDisplayValue('ada@example.org')).toBeInTheDocument();
  });

  it('opens the tab named in the URL, and puts the chosen tab in the URL', () => {
    renderAt('/app/settings/security');
    expect(screen.getAllByLabelText(/password/i).length).toBeGreaterThan(0);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    fireEvent.click(tabs[3]);
    expect(screen.getByTestId('url')).toHaveTextContent(
      '/app/settings/account',
    );
  });

  it('asks for the current password only once the email changes', () => {
    renderAt('/app/settings/profile');
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue('ada@example.org'), {
      target: { value: 'ada@example.com' },
    });
    expect(screen.getAllByLabelText(/password/i).length).toBeGreaterThan(0);
  });

  it('shows that the email is not confirmed yet', () => {
    renderAt('/app/settings/profile', { ...user, isEmailConfirmed: false });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('hides the password form when password login is off', () => {
    settings.classic = 'false';
    renderAt('/app/settings/security');
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  });

  it('masks the API token until asked, and reads the current one', () => {
    // localStorage differs between Node versions: spy on the store instead.
    const getToken = vi
      .spyOn(storage, 'getToken')
      .mockReturnValue('first-token');
    const { unmount } = renderAt('/app/settings/api');
    expect(screen.queryByDisplayValue('first-token')).not.toBeInTheDocument();
    unmount();
    // A password change stores a new token: the tab shows that one.
    getToken.mockReturnValue('second-token');
    renderAt('/app/settings/api');
    fireEvent.click(screen.getAllByRole('button')[0]);
    expect(screen.getByDisplayValue('second-token')).toBeInTheDocument();
  });

  it('deletes the account only once the email is typed', async () => {
    renderAt('/app/settings/account');
    fireEvent.click(screen.getAllByRole('button').at(-1)!);
    const field = await screen.findByLabelText(/ada@example\.org/);
    const buttons = screen.getAllByRole('button');
    const confirm = buttons.at(-1)!;
    expect(confirm).toBeDisabled();
    fireEvent.change(field, { target: { value: 'wrong@example.org' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(field, { target: { value: ' ADA@example.org ' } });
    expect(confirm).toBeEnabled();
    deleteAccount.mockResolvedValue(false);
    fireEvent.click(confirm);
    expect(deleteAccount).toHaveBeenCalledWith(7);
  });
});
