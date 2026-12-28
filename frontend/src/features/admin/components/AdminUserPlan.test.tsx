import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import type { PlanStatus } from '../../user-setting/api/billing';
import { AdminUserPlan } from './AdminUserPlan';

const free: PlanStatus = { plan: 'free', subscription: null, granted: null };
const renderPlan = (status = free, _isAdmin = false) =>
  renderWithProviders(
    <AdminUserPlan user={{ id: 7, _isAdmin }} status={status} />,
  );

describe('AdminUserPlan', () => {
  const fetchMock = vi.fn();
  const sent = () => {
    const [url, init] = fetchMock.mock.calls[0];
    return [new URL(url).pathname, init.method, JSON.parse(init.body)];
  };
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify(free)));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_BACKEND_URL', 'http://backend');
  });

  it('gives a plan until a day', async () => {
    renderPlan();
    expect(screen.getByText('Current plan: Free')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Take back' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Until/), {
      target: { value: '2099-12-31' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Give a plan' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent()).toEqual([
      '/user-management/users/7/plan',
      'PUT',
      { plan: 'pro', until: '2099-12-31' },
    ]);
  });

  it('shows where the plan comes from, and takes it back', async () => {
    renderPlan({
      plan: 'max',
      subscription: {
        plan: 'pro',
        status: 'past_due',
        renewsAt: null,
        endsAt: null,
      },
      granted: { plan: 'max', until: '2099-12-31T12:00:00Z' },
    });
    expect(
      screen.getByText('Pro subscription, status in Stripe: past_due'),
    ).toBeVisible();
    expect(screen.getByText('Max given until December 31, 2099')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Take back' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent()[2]).toEqual({ plan: null });
  });

  it('has nothing to give to an administrator', () => {
    renderPlan({ ...free, plan: 'max' }, true);
    expect(screen.getByText('Administrators have no limit.')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
