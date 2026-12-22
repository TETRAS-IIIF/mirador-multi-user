import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { clearTestQueries, renderWithProviders } from '../../test/test-utils';
import { AiProvidersSection } from './AiProvidersSection';
import { AssistantModelSelect } from '../assistant/components/AssistantModelSelect';
import { UserSettings } from './UserSettings';
import type { User } from '../auth/types/types';

const api = vi.hoisted(() => ({
  getProviderKeys: vi.fn(),
  saveProviderKey: vi.fn(),
  removeProviderKey: vi.fn(),
  removeAllProviderKeys: vi.fn(),
}));
vi.mock('../assistant/api', async (original) => ({
  ...(await original<typeof import('../assistant/api')>()),
  isAssistantEnabled: () => true,
  ...api,
}));
const calls = vi.hoisted(() => [] as string[]);
vi.mock('../auth/api/deleteAccount', () => ({
  deleteAccount: vi.fn(async () => {
    calls.push('account');
    return false;
  }),
}));

const keys = (over = {}) => ({
  enabled: true,
  allowed: true,
  providers: [
    {
      id: 'anthropic',
      label: 'Anthropic',
      key: { last4: 'WXYZ', updatedAt: '2026-12-01T00:00:00Z' },
    },
    { id: 'mistral', label: 'Mistral', key: null },
  ],
  ...over,
});
const user = {
  id: 7,
  mail: 'ada@example.org',
  name: 'Ada',
  createdAt: new Date('2025-03-04'),
} as User;
const settings = (path: string) =>
  renderWithProviders(
    <MemoryRouter initialEntries={[path]}>
      <UserSettings user={user} />
    </MemoryRouter>,
  );

describe('AI providers settings', () => {
  beforeEach(() => {
    clearTestQueries();
    calls.length = 0;
    Object.values(api).forEach((mock) => mock.mockReset());
    api.getProviderKeys.mockResolvedValue(keys());
  });

  it('saves a key, then empties the field', async () => {
    api.saveProviderKey.mockResolvedValue(undefined);
    renderWithProviders(<AiProvidersSection />);
    expect(await screen.findByText(/WXYZ/)).toBeInTheDocument();
    const field = screen.getByLabelText('Mistral API key');
    expect(field).toHaveAttribute('type', 'password');
    fireEvent.change(field, { target: { value: ' my-mistral-key ' } });
    fireEvent.submit(field.closest('form')!);
    await waitFor(() => expect(field).toHaveValue(''));
    expect(api.saveProviderKey).toHaveBeenCalledWith(
      'mistral',
      'my-mistral-key',
    );
  });

  it('shows why a key was refused, and keeps it to be corrected', async () => {
    api.saveProviderKey.mockRejectedValue(
      new Error('Mistral refused this key.'),
    );
    renderWithProviders(<AiProvidersSection />);
    const field = await screen.findByLabelText('Mistral API key');
    fireEvent.change(field, { target: { value: 'wrong' } });
    fireEvent.submit(field.closest('form')!);
    expect(
      await screen.findByText('Mistral refused this key.'),
    ).toBeInTheDocument();
    expect(field).toHaveValue('wrong');
  });

  it('without Pro or Max: no field, but a saved key can be removed', async () => {
    api.getProviderKeys.mockResolvedValue(keys({ allowed: false }));
    api.removeProviderKey.mockResolvedValue(undefined);
    renderWithProviders(<AiProvidersSection />);
    expect(await screen.findByText(/Pro and Max/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Mistral API key')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove the Anthropic key' }),
    );
    await waitFor(() =>
      expect(api.removeProviderKey).toHaveBeenCalledWith('anthropic'),
    );
  });

  it('shows the tab only where the instance takes keys', async () => {
    const { unmount } = settings('/app/settings/profile');
    expect(
      await screen.findByRole('tab', { name: 'AI providers' }),
    ).toBeInTheDocument();
    unmount();
    clearTestQueries();
    api.getProviderKeys.mockResolvedValue(keys({ enabled: false }));
    settings('/app/settings/profile');
    await waitFor(() => expect(api.getProviderKeys).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('tab', { name: 'AI providers' })).toBeNull();
  });

  it('deletes the keys before the account, even if that fails', async () => {
    api.removeAllProviderKeys.mockImplementation(async () => {
      calls.push('keys');
      throw new Error('down');
    });
    settings('/app/settings/account');
    fireEvent.click(screen.getAllByRole('button').at(-1)!);
    fireEvent.change(await screen.findByLabelText(/ada@example\.org/), {
      target: { value: 'ada@example.org' },
    });
    fireEvent.click(screen.getAllByRole('button').at(-1)!);
    await waitFor(() => expect(calls).toEqual(['keys', 'account']));
  });
});

describe('model picker', () => {
  it('groups models by provider and says whose key is used', async () => {
    const onChange = vi.fn();
    renderWithProviders(
      <AssistantModelSelect
        model="a"
        disabled={false}
        onChange={onChange}
        models={[
          { id: 'a', label: 'Opus', costTier: 3, providerLabel: 'Anthropic' },
          {
            id: 'b',
            label: 'Large',
            costTier: 1,
            providerLabel: 'Mistral',
            keySource: 'user',
          },
        ]}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('combobox'));
    expect(await screen.findByText('Anthropic')).toBeInTheDocument();
    expect(screen.getByText('Mistral · your key')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /Large/ }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
