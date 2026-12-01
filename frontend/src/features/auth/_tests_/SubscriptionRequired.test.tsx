import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { screen } from '@testing-library/react';

import { renderWithProviders } from '../../../test/test-utils';
import { SubscriptionRequired } from '../components/SubscriptionRequired';
import { OpenIdConnect } from '../components/OpenIdConnect';

const mutateAsyncMock = vi.fn();
vi.mock('../hooks/useOpenIdConnectLogin.ts', () => ({
  useOpenIdConnectLogin: () => ({ mutateAsync: mutateAsyncMock }),
}));

describe('SubscriptionRequired', () => {
  it('links to the subscription page', () => {
    renderWithProviders(
      <SubscriptionRequired subscriptionUrl="https://pay.example.org/account" />,
    );
    expect(
      screen.getByRole('link', { name: /manage my subscription/i }),
    ).toHaveAttribute('href', 'https://pay.example.org/account');
  });

  it('shows no link without a URL or with a non-http one', () => {
    const { unmount } = renderWithProviders(
      <SubscriptionRequired subscriptionUrl={null} />,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    unmount();
    renderWithProviders(
      <SubscriptionRequired subscriptionUrl="javascript:alert(1)" />,
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('OpenIdConnect callback', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/auth/openId-callback?code=abc');
  });
  afterEach(() => {
    window.history.pushState({}, '', '/');
    vi.clearAllMocks();
  });

  it('shows the subscription page when the login is refused for it', async () => {
    mutateAsyncMock.mockRejectedValueOnce(
      Object.assign(new Error('An active subscription is required.'), {
        code: 'SUBSCRIPTION_REQUIRED',
        subscriptionUrl: 'https://pay.example.org/account',
      }),
    );
    renderWithProviders(
      <MemoryRouter>
        <OpenIdConnect />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole('link', { name: /manage my subscription/i }),
    ).toHaveAttribute('href', 'https://pay.example.org/account');
    expect(mutateAsyncMock).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'abc' }),
    );
  });
});
