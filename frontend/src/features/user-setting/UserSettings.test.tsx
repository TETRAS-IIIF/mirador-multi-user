import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { renderWithProviders } from '../../test/test-utils';
import { UserSettings } from './UserSettings';
import { User } from '../auth/types/types';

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

const apiTokens = vi.hoisted(() => ({
  listApiTokens: vi.fn(),
  createApiToken: vi.fn(),
  revokeApiToken: vi.fn(),
  revokeAllApiTokens: vi.fn(),
}));
vi.mock('./api/apiTokens', () => apiTokens);

const usage = vi.hoisted(() => ({ getMyUsage: vi.fn() }));
vi.mock('./api/usage', () => usage);

const billing = vi.hoisted(() => ({ getPlanPage: vi.fn() }));
vi.mock('./api/billing', () => billing);

const logins = vi.hoisted(() => ({ getMyLogins: vi.fn() }));
vi.mock('./api/logins', () => logins);

const exportData = vi.hoisted(() => ({ downloadMyData: vi.fn() }));
vi.mock('./api/exportData', () => exportData);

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
    apiTokens.listApiTokens.mockResolvedValue([
      {
        id: 3,
        name: 'export script',
        prefix: 'mmu_pat_ab12',
        scope: 'read',
        createdAt: '2026-01-01T00:00:00Z',
        lastUsedAt: null,
        expiresAt: null,
      },
    ]);
    apiTokens.createApiToken.mockResolvedValue({
      token: 'mmu_pat_secret',
      apiToken: { id: 4 },
    });
    apiTokens.revokeApiToken.mockResolvedValue(undefined);
    logins.getMyLogins.mockResolvedValue([
      {
        id: 2,
        createdAt: '2026-12-14T09:30:00Z',
        method: 'oidc',
        network: '203.0.113.0',
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
      },
      {
        id: 1,
        createdAt: '2026-12-01T18:00:00Z',
        method: 'password',
        network: null,
        userAgent: 'curl/8.5.0',
      },
    ]);
    usage.getMyUsage.mockResolvedValue({
      projects: 4,
      manifests: 2,
      media: 7,
      mediaInTrash: 1,
      storageBytes: 1_500_000,
      limits: {
        projects: null,
        manifests: null,
        media: null,
        storageBytes: null,
      },
      computedAt: '2026-12-15T10:00:00Z',
    });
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
    expect(tabs).toHaveLength(6);
    fireEvent.click(tabs[5]);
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

  it('lists the API tokens without their secret, and revokes one', async () => {
    renderAt('/app/settings/api');
    expect(await screen.findByText('export script')).toBeInTheDocument();
    expect(screen.getByText('mmu_pat_ab12…')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /export script/ }));
    await waitFor(() => expect(apiTokens.revokeApiToken).toHaveBeenCalled());
    expect(apiTokens.revokeApiToken.mock.calls[0][0]).toBe(3);
  });

  it('creates a token and shows it once', async () => {
    renderAt('/app/settings/api');
    await screen.findByText('export script');
    fireEvent.click(screen.getAllByRole('button').at(-2)!);
    const name = await screen.findByRole('textbox');
    fireEvent.change(name, { target: { value: 'nightly backup' } });
    fireEvent.submit(name.closest('form')!);
    await waitFor(() =>
      expect(apiTokens.createApiToken).toHaveBeenCalledWith({
        name: 'nightly backup',
        scope: 'read',
        expiresInDays: 90,
      }),
    );
    expect(await screen.findByTestId('new-api-token')).toHaveValue(
      'mmu_pat_secret',
    );
  });

  it('shows what the user owns and the storage used', async () => {
    renderAt('/app/settings/plan');
    const figures = await screen.findByTestId('usage-figures');
    expect(figures).toHaveTextContent('4');
    expect(figures).toHaveTextContent('7');
    expect(figures).toHaveTextContent('1.5 MB');
    // No limit: no progress bar.
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows a bar per limit when the plan sets one', async () => {
    usage.getMyUsage.mockResolvedValue({
      projects: 4,
      manifests: 2,
      media: 7,
      mediaInTrash: 0,
      storageBytes: 1_500_000,
      limits: {
        projects: 10,
        manifests: null,
        media: null,
        storageBytes: 2_000_000,
      },
      computedAt: '2026-12-15T10:00:00Z',
    });
    renderAt('/app/settings/plan');
    // The list may first show the cached figures of another test.
    expect(await screen.findAllByRole('progressbar')).toHaveLength(2);
    expect(screen.getByTestId('usage-figures')).toHaveTextContent('4 / 10');
    expect(screen.getByTestId('usage-figures')).toHaveTextContent(
      '1.5 MB / 2 MB',
    );
  });

  it('names the plan when the instance has plans', async () => {
    usage.getMyUsage.mockResolvedValue({
      projects: 2,
      manifests: 0,
      media: 0,
      mediaInTrash: 0,
      storageBytes: 0,
      limits: {
        projects: 3,
        manifests: null,
        media: null,
        storageBytes: 500_000_000,
      },
      plan: 'free',
      computedAt: '2026-12-15T10:00:00Z',
    });
    // The plans themselves are tested in MyPlan.test.tsx.
    billing.getPlanPage.mockResolvedValue({ plan: 'free', payments: false });
    renderAt('/app/settings/plan');
    expect(await screen.findByTestId('plan-name')).toHaveTextContent('Free');
  });

  it('lists the recent logins on the security tab', async () => {
    renderAt('/app/settings/security');
    const table = await screen.findByRole('table');
    const rows = table.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('203.0.113.0');
    expect(rows[0].textContent).toMatch(/Firefox/);
    expect(rows[1]).toHaveTextContent('—');
  });

  it('exports the data from the account tab', async () => {
    let finish: () => void = () => undefined;
    exportData.downloadMyData.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    renderAt('/app/settings/account');
    const button = screen.getByRole('button', {
      name: /userSettings.exportButton|Export my data/,
    });
    fireEvent.click(button);
    expect(exportData.downloadMyData).toHaveBeenCalledTimes(1);
    // One export at a time.
    await waitFor(() => expect(button).toBeDisabled());
    finish();
    await waitFor(() => expect(button).toBeEnabled());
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
