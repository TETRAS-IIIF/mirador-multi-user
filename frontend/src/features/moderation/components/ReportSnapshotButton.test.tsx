import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test/test-utils';
import { ReportSnapshotButton } from './ReportSnapshotButton';
import { snapshotHashFromPath } from '../api/moderation';

const respond = (status: number) =>
  vi.fn(async () => ({ ok: status < 300, status }) as Response);

describe('ReportSnapshotButton', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', respond(201));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const openAndPick = async () => {
    const user = userEvent.setup();
    renderWithProviders(<ReportSnapshotButton hash="abc123" />);
    await user.click(screen.getByRole('button', { name: 'Report' }));
    const send = screen.getByRole('button', { name: 'Send the report' });
    expect(send).toHaveProperty('disabled', true);
    await user.click(
      screen.getByLabelText('It infringes copyright or other rights'),
    );
    return { user, send };
  };

  it('sends the reason and message without a login', async () => {
    const { user, send } = await openAndPick();
    await user.type(screen.getByLabelText('Details (optional)'), ' Mine ');
    await user.click(send);

    expect(await screen.findByText(/will review your report/)).toBeTruthy();
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/snapshots\/abc123\/report$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      reason: 'copyright',
      message: 'Mine',
    });
    expect(init.headers).not.toHaveProperty('Authorization');
    // Sent: the form is gone, nothing can be sent twice.
    expect(
      screen.queryByRole('button', { name: 'Send the report' }),
    ).toBeNull();
  });

  it.each([
    [404, 'This publication is no longer available.'],
    [429, 'Too many reports from your network. Please try again later.'],
    [500, 'The report could not be sent. Please try again later.'],
  ])('explains a %i answer', async (status, text) => {
    vi.stubGlobal('fetch', respond(status));
    const { user, send } = await openAndPick();
    await user.click(send);
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe('snapshotHashFromPath', () => {
  it.each([
    ['/mirador/abc123/workspace.json', 'abc123'],
    ['/mirador/abc123/workspace.json/', 'abc123'],
    ['/mirador/abc-123/workspace.json', null],
    ['/mirador/abc123', null],
    ['/app/projects', null],
  ])('%s → %s', (path, hash) => {
    expect(snapshotHashFromPath(path)).toBe(hash);
  });
});
