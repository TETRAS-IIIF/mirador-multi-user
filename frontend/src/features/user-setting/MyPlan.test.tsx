import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { clearTestQueries, renderWithProviders } from '../../test/test-utils';
import { MyPlan } from './MyPlan';
import type { PlanPage } from './api/billing';

const api = vi.hoisted(() => ({
  getPlanPage: vi.fn(),
  refreshPlanPage: vi.fn(),
  getCheckoutUrl: vi.fn(),
  getPortalUrl: vi.fn(),
}));
vi.mock('./api/billing', () => api);

const limits = {
  projects: null,
  storageBytes: 20e9,
  fileBytes: 500e6,
  people: null,
  publishedProjects: null,
  apiAccess: true,
};
const page = (fields: Partial<PlanPage> = {}): PlanPage => ({
  plan: 'free',
  payments: true,
  subscription: null,
  granted: null,
  limits: {
    free: {
      projects: 3,
      storageBytes: 500e6,
      fileBytes: 20e6,
      people: 2,
      publishedProjects: 1,
      apiAccess: false,
    },
    pro: limits,
    max: { ...limits, storageBytes: 100e9, fileBytes: 2e9 },
  },
  prices: [
    { plan: 'pro', interval: 'month', amounts: { eur: 2400, usd: 2000 } },
    { plan: 'pro', interval: 'year', amounts: { eur: 24480, usd: 20400 } },
    { plan: 'max', interval: 'month', amounts: { eur: 12000, usd: 10000 } },
  ],
  ...fields,
});
const pro = (fields = {}) =>
  page({
    plan: 'pro',
    subscription: {
      plan: 'pro',
      status: 'active',
      renewsAt: '2027-02-15T12:00:00Z',
      endsAt: null,
      ...fields,
    },
  });

const Url = () => {
  const { pathname, search } = useLocation();
  return <span data-testid="url">{pathname + search}</span>;
};
const renderPlan = (isAdmin = false, search = '') =>
  renderWithProviders(
    <MemoryRouter initialEntries={[`/app/settings/plan${search}`]}>
      <Url />
      <MyPlan isAdmin={isAdmin} />
    </MemoryRouter>,
  );
const card = (name: string) => screen.findByRole('region', { name });

describe('MyPlan', () => {
  const assign = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    clearTestQueries();
    vi.stubGlobal('location', { ...window.location, assign });
    api.getPlanPage.mockResolvedValue(page());
  });

  it('shows the plans with their limits, and the price asked for', async () => {
    renderPlan();
    expect(await screen.findByTestId('plan-name')).toHaveTextContent('Free');
    const free = await card('Free');
    expect(free).toHaveTextContent('Current plan');
    expect(free).toHaveTextContent('3 projects');
    expect(free).not.toHaveTextContent('API access');
    expect(within(free).queryByRole('button')).toBeNull();

    expect(await card('Pro')).toHaveTextContent('€24 / month');
    expect(await card('Pro')).toHaveTextContent('VAT included');
    fireEvent.click(screen.getByRole('button', { name: 'Yearly' }));
    expect(await card('Pro')).toHaveTextContent('€20.40 / month');
    expect(await card('Pro')).toHaveTextContent('€244.80 billed yearly');
    fireEvent.click(screen.getByRole('button', { name: '$' }));
    expect(await card('Pro')).toHaveTextContent('$17 / month');
    expect(await card('Pro')).toHaveTextContent('before tax');
    // Max is sold by the month only.
    expect(await card('Max')).toHaveTextContent('$100 / month');
    expect(await card('Max')).toHaveTextContent('Billed monthly');
  });

  it('opens the payment page for the chosen plan, period and currency', async () => {
    api.getCheckoutUrl.mockResolvedValue('https://checkout.stripe.com/1');
    renderPlan();
    await screen.findByTestId('plan-name');
    fireEvent.click(screen.getByRole('button', { name: 'Yearly' }));
    fireEvent.click(screen.getByRole('button', { name: '$' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose Max' }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/1'),
    );
    expect(api.getCheckoutUrl).toHaveBeenCalledWith({
      plan: 'max',
      interval: 'month',
      currency: 'usd',
    });
    // No second click while the page opens.
    expect(screen.getByRole('button', { name: 'Choose Pro' })).toBeDisabled();
  });

  it('says when the payment page cannot be opened, and lets try again', async () => {
    api.getCheckoutUrl.mockRejectedValue(new Error('down'));
    renderPlan();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Pro' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Choose Pro' })).toBeEnabled(),
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it('back from Stripe: asks for the fresh plan and cleans the address', async () => {
    api.refreshPlanPage.mockResolvedValue(pro());
    renderPlan(false, '?from=stripe');
    expect(await screen.findByTestId('plan-name')).toHaveTextContent('Pro');
    expect(screen.getByText('Renews on February 15, 2027.')).toBeVisible();
    await waitFor(() =>
      expect(screen.getByTestId('url')).toHaveTextContent(
        /^\/app\/settings\/plan$/,
      ),
    );
    expect(api.getPlanPage).not.toHaveBeenCalled();
  });

  it('back from Stripe while it is down: shows the known plan', async () => {
    api.refreshPlanPage.mockRejectedValue(new Error('down'));
    renderPlan(false, '?from=stripe');
    expect(await screen.findByTestId('plan-name')).toHaveTextContent('Free');
  });

  it('a subscriber manages the subscription, or moves to another plan', async () => {
    api.getPlanPage.mockResolvedValue(pro());
    api.getPortalUrl.mockResolvedValue('https://billing.stripe.com/1');
    renderPlan();
    expect(
      await screen.findByRole('button', { name: 'Choose Max' }),
    ).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Choose Pro' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Manage subscription' }),
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://billing.stripe.com/1'),
    );
  });

  it.each([
    [{ status: 'past_due' }, /last payment was refused/],
    [{ status: 'unpaid' }, /not paid/],
    [
      { renewsAt: null, endsAt: '2027-02-15T12:00:00Z' },
      /cancelled and ends on February 15, 2027/,
    ],
  ])('says what happens to the subscription: %j', async (fields, text) => {
    api.getPlanPage.mockResolvedValue(pro(fields));
    renderPlan();
    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.queryByText(/Renews on/)).toBeNull();
  });

  it('a plan given by an admin: until when, and only higher ones to buy', async () => {
    api.getPlanPage.mockResolvedValue(
      page({
        plan: 'pro',
        granted: { plan: 'pro', until: '2027-02-15T12:00:00Z' },
      }),
    );
    renderPlan();
    expect(
      await screen.findByText(/given to you .* until February 15, 2027/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Choose Pro' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose Max' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Manage subscription' }),
    ).toBeNull();
  });

  it('sells nothing to administrators, nor without Stripe', async () => {
    api.getPlanPage.mockResolvedValue(page({ plan: 'max' }));
    const { unmount } = renderPlan(true);
    expect(await screen.findByText(/you have no limit/)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Pro' })).toBeNull();
    unmount();
    clearTestQueries();

    api.getPlanPage.mockResolvedValue(page({ payments: false }));
    renderPlan();
    expect(
      await screen.findByText(/given by the administrators/),
    ).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Pro' })).toBeNull();
  });
});
