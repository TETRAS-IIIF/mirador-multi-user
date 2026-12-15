import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test/test-utils';
import { ModerationTab } from './ModerationTab';

const report = {
  id: 7,
  reason: 'copyright',
  message: 'This is my photo',
  network: '203.0.113.0',
  createdAt: '2026-12-01T10:00:00.000Z',
  resolvedAt: null,
  snapshot: {
    id: 3,
    title: 'Reported snapshot',
    hash: 'abc123',
    listed: true,
    moderation: 'ok',
  },
};

const snapshot = {
  id: 3,
  title: 'Reported snapshot',
  hash: 'abc123',
  creator: 'alice',
  authorName: null,
  listed: true,
  moderation: 'ok',
  publishedAt: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
  projectId: 1,
  projectTitle: 'My project',
  size: 10,
  openReports: 1,
};

const page = (items: unknown[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
});

const json = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as Response;

describe('ModerationTab', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH' || init?.method === 'POST') {
          return json({});
        }
        if (url.includes('/moderation/reports')) return json(page([report]));
        return json(page([snapshot]));
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const calls = () =>
    vi.mocked(fetch).mock.calls as unknown as [string, RequestInit?][];

  it('lists open reports and takes a snapshot down, closing its reports', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ModerationTab />);
    const row = (await screen.findByText('This is my photo')).closest('tr')!;
    expect(
      within(row).getByText('Reported snapshot').getAttribute('href'),
    ).toBe('/mirador/abc123/workspace.json');
    expect(calls()[0][0]).toMatch(/moderation\/reports\?status=open&page=1/);

    await user.click(within(row).getByRole('button', { name: 'Take down' }));
    const patch = calls().find(([, init]) => init?.method === 'PATCH')!;
    expect(patch[0]).toMatch(/moderation\/snapshots\/3$/);
    expect(JSON.parse(String(patch[1]?.body))).toEqual({
      moderation: 'taken_down',
      resolveReports: true,
    });
  });

  it('marks a report as handled', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ModerationTab />);
    const row = (await screen.findByText('This is my photo')).closest('tr')!;
    await user.click(
      within(row).getByRole('button', { name: 'Mark as handled' }),
    );
    const post = calls().find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toMatch(/moderation\/reports\/7\/resolve$/);
  });

  it('lists snapshots and filters those with open reports', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ModerationTab />);
    await user.click(
      screen.getByRole('button', { name: 'Published snapshots' }),
    );
    expect(await screen.findByText('My project')).toBeTruthy();
    await user.click(screen.getByLabelText('With open reports'));
    await vi.waitFor(() =>
      expect(
        calls().some(([url]) =>
          /moderation\/snapshots\?.*reported=true/.test(url),
        ),
      ).toBe(true),
    );
  });
});
