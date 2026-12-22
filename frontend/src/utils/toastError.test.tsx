import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { HttpError } from './errorMessage.ts';
import { toastError } from './toastError.tsx';

const t = (key: string) => key;

const show = (options: Parameters<typeof toastError>[1]) => {
  render(<Toaster />);
  act(() => {
    toastError(t, options);
  });
};

describe('toastError', () => {
  afterEach(() => {
    act(() => toast.remove());
  });

  it('says what failed and what to do next, and Retry repeats the action', async () => {
    const retry = vi.fn();
    show({ what: 'Saving failed.', error: new HttpError(503), retry });
    expect(await screen.findByText('Saving failed.')).toBeInTheDocument();
    expect(screen.getByText('requestError.server')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('says the input is kept when the form stays open', async () => {
    show({ what: 'x', error: new TypeError('Failed to fetch'), inputKept: true });
    expect(
      await screen.findByText(/requestError\.offline requestError\.inputKept/),
    ).toBeInTheDocument();
  });

  it('asks to sign in again on 401, without Retry', async () => {
    const retry = vi.fn();
    show({ what: 'x', error: new HttpError(401), retry });
    expect(await screen.findByText('requestError.signedOut')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'requestError.signIn' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'retry' })).toBeNull();
  });

  it('tells who to ask on 403, and offers Reload on 404', async () => {
    show({ what: 'a', error: new HttpError(403), retry: vi.fn() });
    expect(await screen.findByText('requestError.forbidden')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    act(() => {
      toastError(t, { what: 'b', error: new HttpError(404) });
    });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'requestError.reload' }),
      ).toBeInTheDocument(),
    );
  });

  it('explains a plan limit on 402, with a way to the plan', async () => {
    show({ what: 'x', error: new HttpError(402), retry: vi.fn() });
    expect(await screen.findByText('requestError.planLimit')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'requestError.seePlan' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'retry' })).toBeNull();
  });

  it('replaces the toast with the same id instead of stacking it', async () => {
    show({ what: 'Load failed.', error: new HttpError(500), id: 'load' });
    act(() => {
      toastError(t, { what: 'Load failed.', error: new HttpError(500), id: 'load' });
    });
    await screen.findByText('Load failed.');
    expect(screen.getAllByText('Load failed.')).toHaveLength(1);
  });
});
