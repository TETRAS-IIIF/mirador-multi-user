import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '../../../test/test-utils';
import { LoginForm } from '../components/LoginForm';

const mutateAsyncMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../../../utils/auth', () => ({
  useLogin: () => ({
    mutateAsync: mutateAsyncMock,
    isPending: false,
    isError: false,
    error: null,
  }),
}));

describe('LoginPage integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('logs in user when credentials are valid', async () => {
    const user = userEvent.setup();

    renderWithProviders(
      <MemoryRouter>
        <LoginForm />
      </MemoryRouter>,
    );

    // Wait for form to be rendered
    const mailInput = await screen.findByLabelText(/mail/i);
    const passwordInput = screen.getByLabelText(/password/i);
    const submitButton = screen.getByRole('button', { name: /submit/i });

    // Verify inputs are present
    expect(mailInput).toBeInTheDocument();
    expect(passwordInput).toBeInTheDocument();
    expect(submitButton).toBeInTheDocument();

    // Fill the form
    await user.type(mailInput, 'user@example.com');
    await user.type(passwordInput, 'password123');

    // Verify inputs have correct values
    expect(mailInput).toHaveValue('user@example.com');
    expect(passwordInput).toHaveValue('password123');

    // Submit the form
    await user.click(submitButton);

    // Assert: login mutation was called with correct data
    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalledTimes(1);

      // Check first argument (form data)
      expect(mutateAsyncMock).toHaveBeenCalledWith(
        {
          mail: 'user@example.com',
          password: 'password123',
        },
        expect.objectContaining({
          onSuccess: expect.any(Function),
        }),
      );
    });
  });

  it('shows validation errors for empty fields', async () => {
    const user = userEvent.setup();

    renderWithProviders(
      <MemoryRouter>
        <LoginForm />
      </MemoryRouter>,
    );

    const submitButton = screen.getByRole('button', { name: /submit/i });

    // Try to submit empty form
    await user.click(submitButton);

    // Assert: login mutation was NOT called
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });

  it('handles invalid email format', async () => {
    const user = userEvent.setup();

    renderWithProviders(
      <MemoryRouter>
        <LoginForm />
      </MemoryRouter>,
    );

    const mailInput = await screen.findByLabelText(/mail/i);
    const passwordInput = screen.getByLabelText(/password/i);
    const submitButton = screen.getByRole('button', { name: /submit/i });

    // Type invalid email
    await user.type(mailInput, 'invalid-email');
    await user.type(passwordInput, 'password123');
    await user.click(submitButton);

    // Should not call login with invalid email
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });

  it('opens the projects page after a successful login', async () => {
    const user = userEvent.setup();

    renderWithProviders(
      <MemoryRouter initialEntries={['/auth/login']}>
        <Routes>
          <Route path="/auth/login" element={<LoginForm />} />
          <Route path="/app/my-projects" element={<p>projects page</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await user.type(await screen.findByLabelText(/mail/i), 'user@example.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /submit/i }));
    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));

    // The login succeeded: the form's onSuccess callback navigates.
    const [[, options]] = mutateAsyncMock.mock.calls;
    expect(options?.onSuccess).toBeInstanceOf(Function);
    act(() => options.onSuccess());

    expect(await screen.findByText('projects page')).toBeInTheDocument();
  });

  it('shows the subscription link when login needs a subscription', async () => {
    const user = userEvent.setup();
    mutateAsyncMock.mockRejectedValueOnce(
      Object.assign(new Error('An active subscription is required.'), {
        code: 'SUBSCRIPTION_REQUIRED',
        subscriptionUrl: 'https://pay.example.org/account',
      }),
    );

    renderWithProviders(
      <MemoryRouter>
        <LoginForm />
      </MemoryRouter>,
    );

    await user.type(await screen.findByLabelText(/mail/i), 'user@example.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(screen.getByRole('button', { name: /submit/i }));

    const link = await screen.findByRole('link', {
      name: /manage my subscription/i,
    });
    expect(link).toHaveAttribute('href', 'https://pay.example.org/account');
  });
});
