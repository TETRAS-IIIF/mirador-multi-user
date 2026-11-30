import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { RejectDialog } from '../components/RejectDialog';
import { acceptanceRate, topReasons } from '../reviewStats';

describe('reject dialog', () => {
  const open = () => {
    const onReject = vi.fn();
    renderWithProviders(
      <RejectDialog
        open
        count={3}
        onClose={() => undefined}
        onReject={onReject}
      />,
    );
    return onReject;
  };

  it('picks a reason with a digit and rejects with Enter', () => {
    const onReject = open();
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Reject 3 drafts?');
    fireEvent.keyDown(dialog, { key: '1' });
    expect(
      (screen.getByLabelText(/Wrong region/) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.keyDown(dialog, { key: 'Enter' });
    expect(onReject).toHaveBeenCalledWith({
      reason: 'wrong_region',
      comment: undefined,
    });
  });

  it('keeps digits typed in the comment in the comment', () => {
    const onReject = open();
    const comment = screen.getByLabelText('Comment (optional)');
    fireEvent.change(comment, { target: { value: 'page 4' } });
    fireEvent.keyDown(comment, { key: '4' });
    expect(
      (screen.getByLabelText(/Not useful/) as HTMLInputElement).checked,
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Reject (3)' }));
    expect(onReject).toHaveBeenCalledWith({
      reason: undefined,
      comment: 'page 4',
    });
  });
});

describe('quality figures', () => {
  const stats = {
    model: 'm',
    accepted: 6,
    edited: 2,
    waiting: 10,
    rejected: 2,
    reasons: { wrong_text: 1, wrong_region: 3, none: 2 },
  };

  it('counts what was kept among the reviewed drafts', () => {
    expect(acceptanceRate(stats)).toBe(0.8);
    expect(
      acceptanceRate({ ...stats, accepted: 0, edited: 0, rejected: 0 }),
    ).toBeNull();
  });

  it('lists the main reasons first', () => {
    expect(topReasons(stats, 2)).toEqual([
      ['wrong_region', 3],
      ['none', 2],
    ]);
  });
});
