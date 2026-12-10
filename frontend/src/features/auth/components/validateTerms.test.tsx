import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import toast from 'react-hot-toast';
import { renderWithProviders } from '../../../test/test-utils';
import { ValidateTerms } from './validateTerms.tsx';
import { toastError } from '../../../utils/toastError.tsx';

vi.mock('react-i18next', async () => ({
  ...(await vi.importActual<typeof import('react-i18next')>('react-i18next')),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});
vi.mock('../../../utils/toastError.tsx', () => ({ toastError: vi.fn() }));
vi.mock('./Layout.tsx', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const fetchMock = vi.fn();

describe('accepting the terms', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    vi.mocked(toastError).mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not claim success when the server refuses, and Retry sends it again', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 500 }));
    renderWithProviders(
      <MemoryRouter>
        <ValidateTerms />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'validateTerms' }));

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(toast.success).not.toHaveBeenCalled();
    const [, options] = vi.mocked(toastError).mock.calls[0];
    expect(options.what).toBe('termsValidationFailed');

    await options.retry!();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
