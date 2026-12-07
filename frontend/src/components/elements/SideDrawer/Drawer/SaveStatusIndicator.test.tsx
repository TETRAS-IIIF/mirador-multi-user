import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SaveStatusIndicator } from './SaveStatusIndicator.tsx';
import { formatSavedAgo } from '../../../../features/projects/utils/formatSavedAgo.ts';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

describe('SaveStatusIndicator', () => {
  it.each([
    ['saved', 'saveStatusSaved'],
    ['saving', 'saveStatusSaving'],
    ['dirty', 'saveStatusDirty'],
    ['error', 'saveStatusError'],
  ] as const)('shows the %s state', (status, label) => {
    render(
      <SaveStatusIndicator
        status={status}
        lastSavedAt={null}
        onRetry={vi.fn()}
        open
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(label);
    expect(screen.getByRole('status')).toHaveAttribute('data-status', status);
  });

  it('says how long ago the last save was', () => {
    render(
      <SaveStatusIndicator
        status="saved"
        lastSavedAt={Date.now() - 12_000}
        onRetry={vi.fn()}
        open
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'saveStatusSaved · 12 seconds ago',
    );
  });

  it('offers Retry only after a failure', async () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <SaveStatusIndicator
        status="dirty"
        lastSavedAt={null}
        onRetry={onRetry}
        open
      />,
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    rerender(
      <SaveStatusIndicator
        status="error"
        lastSavedAt={null}
        onRetry={onRetry}
        open
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'saveStatusRetry' }),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps Retry reachable when the drawer is collapsed', async () => {
    const onRetry = vi.fn();
    render(
      <SaveStatusIndicator
        status="error"
        lastSavedAt={null}
        onRetry={onRetry}
        open={false}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('formatSavedAgo', () => {
  it('uses seconds, then minutes, then hours', () => {
    const now = 10_000_000;
    expect(formatSavedAgo(now - 5_000, now, 'en')).toBe('5 seconds ago');
    expect(formatSavedAgo(now - 3 * 60_000, now, 'en')).toBe('3 minutes ago');
    expect(formatSavedAgo(now - 2 * 3_600_000, now, 'en')).toBe('2 hours ago');
    expect(formatSavedAgo(now - 5_000, now, 'fr')).toBe('il y a 5 secondes');
  });
});
