import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  clearTestQueries,
  renderWithProviders,
} from '../../../test/test-utils';
import { LinkCheckBadge } from '../components/LinkCheckBadge';
import { ProjectLinkBanner } from '../components/ProjectLinkBanner';
import { NotificationsSection } from '../components/NotificationsSection';
import { LinkCheckAdminTab } from '../components/LinkCheckAdminTab';
import { failedManifestUrls } from '../failedManifests';

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

const broken = (problem: string, httpStatus: number | null = 404) => ({
  status: 'broken',
  problem,
  httpStatus,
  lastCheckedAt: '2026-12-15T03:00:00.000Z',
  brokenSince: '2026-12-14T03:00:00.000Z',
  brokenMediaCount: problem === 'media_unavailable' ? 2 : null,
});

let routes: Record<string, (init?: RequestInit) => Response>;

beforeEach(() => {
  clearTestQueries();
  routes = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const route = Object.keys(routes).find((r) => url.endsWith(r));
      if (!route) return json({}, 404);
      return routes[route](init);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const calls = () =>
  vi.mocked(fetch).mock.calls as unknown as [string, RequestInit?][];

describe('LinkCheckBadge', () => {
  it('shows nothing for an item without a broken link', async () => {
    routes['/link-check/problems'] = () =>
      json({ manifests: { 9: broken('http_error') }, media: {} });
    renderWithProviders(<LinkCheckBadge resource="manifest" id={1} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('explains a broken link and checks it again', async () => {
    routes['/link-check/problems'] = () =>
      json({ manifests: { 1: broken('http_error', 404) }, media: {} });
    routes['/link-check/manifest/1/check'] = () =>
      json({ ...broken('http_error'), status: 'ok', problem: null });
    renderWithProviders(<LinkCheckBadge resource="manifest" id={1} />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Broken link' }),
    );
    expect(
      screen.getByText('The server no longer serves this resource (HTTP 404).'),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('It works again.')).toBeTruthy();
    expect(
      calls().some(
        ([url, init]) =>
          url.endsWith('/link-check/manifest/1/check') &&
          init?.method === 'POST',
      ),
    ).toBe(true);
  });

  it('a CORS refusal says the browser blocks it, with advice', async () => {
    routes['/link-check/problems'] = () =>
      json({ manifests: {}, media: { 4: broken('cors_blocked', 200) } });
    renderWithProviders(<LinkCheckBadge resource="media" id={4} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Blocked by the browser' }),
    );
    expect(
      screen.getByText(/does not allow .* to load it \(CORS\)/),
    ).toBeTruthy();
    expect(screen.getByText(/import a copy of the resource/)).toBeTruthy();
  });

  it('a created manifest with broken media: count, no check button', async () => {
    routes['/link-check/problems'] = () =>
      json({ manifests: { 2: broken('media_unavailable', null) }, media: {} });
    renderWithProviders(<LinkCheckBadge resource="manifest" id={2} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Broken link' }),
    );
    expect(
      screen.getByText(
        '2 media used in this manifest are no longer available.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  });
});

describe('failedManifestUrls', () => {
  it('lists manifests in error that are not loading again', () => {
    expect(
      failedManifestUrls({
        manifests: {
          a: { error: 'Failed to fetch' },
          b: { error: 'x', isFetching: true },
          c: {},
        },
      }),
    ).toEqual(['a']);
    expect(failedManifestUrls({})).toEqual([]);
  });
});

describe('ProjectLinkBanner', () => {
  const fakeStore = (manifests: Record<string, { error?: string }>) => {
    const listeners: (() => void)[] = [];
    let state = { manifests };
    return {
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.push(listener);
        return () => undefined;
      },
      set(next: Record<string, { error?: string }>) {
        state = { manifests: next };
        listeners.forEach((l) => l());
      },
    };
  };

  it('says why a manifest failed, checking each URL once', async () => {
    routes['/link-check/manifest/check-url'] = () =>
      json({
        ...broken('cors_blocked', 200),
        manifestId: 3,
        title: 'Remote codex',
      });
    const store = fakeStore({ 'https://remote.example.org/m.json': {} });
    renderWithProviders(<ProjectLinkBanner viewer={{ store }} />);
    expect(screen.queryByTestId('project-link-banner')).toBeNull();

    act(() =>
      store.set({
        'https://remote.example.org/m.json': { error: 'Failed to fetch' },
      }),
    );
    expect(
      await screen.findByText('A manifest of this project could not be loaded'),
    ).toBeTruthy();
    expect(screen.getByText('Remote codex')).toBeTruthy();
    expect(screen.getByText(/\(CORS\)/)).toBeTruthy();

    act(() =>
      store.set({
        'https://remote.example.org/m.json': { error: 'Failed to fetch' },
      }),
    );
    const asked = calls().filter(([url]) =>
      url.endsWith('/link-check/manifest/check-url'),
    );
    expect(asked).toHaveLength(1);
    expect(JSON.parse(String(asked[0][1]?.body))).toEqual({
      url: 'https://remote.example.org/m.json',
    });
  });

  it('a manifest MMU does not know: the URL and "could not be checked"', async () => {
    routes['/link-check/manifest/check-url'] = () => json({}, 404);
    const store = fakeStore({ 'https://x.example.org/m': { error: 'e' } });
    renderWithProviders(<ProjectLinkBanner viewer={{ store }} />);
    expect(await screen.findByText('https://x.example.org/m')).toBeTruthy();
    expect(screen.getByText(/it could not be checked/)).toBeTruthy();
  });
});

describe('NotificationsSection', () => {
  it('turns the broken link mails off', async () => {
    routes['/link-check/preferences'] = (init) =>
      init?.method === 'PUT'
        ? json(JSON.parse(String(init.body)))
        : json({ linkCheckMails: true });
    renderWithProviders(<NotificationsSection />);
    const toggle = await screen.findByRole('switch', {
      name: 'Email me when a link breaks',
    });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    await userEvent.click(toggle);
    await waitFor(() =>
      expect((toggle as HTMLInputElement).checked).toBe(false),
    );
    const put = calls().find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({
      linkCheckMails: false,
    });
  });
});

describe('LinkCheckAdminTab', () => {
  it('lists suspect and broken links and starts a run', async () => {
    routes['/link-check/admin/run'] = () =>
      json({ started: true, running: true });
    const page = {
      items: [
        {
          ...broken('http_error', 410),
          id: 1,
          resourceType: 'media',
          resourceId: 5,
          url: 'https://remote.example.org/gone.jpg',
          detail: 'HTTP 410 from https://remote.example.org/gone.jpg',
          consecutiveFailures: 2,
          lastOkAt: null,
          title: 'Gone image',
          idCreator: 12,
        },
      ],
      total: 1,
      page: 1,
      size: 50,
      running: false,
    };
    vi.mocked(fetch).mockImplementation((async (url: string) => {
      if (url.includes('/link-check/admin/run')) {
        return json({ started: true, running: true });
      }
      if (url.includes('/link-check/admin?')) return json(page);
      return json({}, 404);
    }) as typeof fetch);
    renderWithProviders(<LinkCheckAdminTab />);
    expect(await screen.findByText('Media #5 · Gone image')).toBeTruthy();
    expect(
      screen.getByText('The server no longer serves this resource (HTTP 410).'),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Check all links now' }),
    );
    await waitFor(() =>
      expect(
        calls().some(
          ([url, init]) =>
            url.endsWith('/link-check/admin/run') && init?.method === 'POST',
        ),
      ).toBe(true),
    );
  });
});
