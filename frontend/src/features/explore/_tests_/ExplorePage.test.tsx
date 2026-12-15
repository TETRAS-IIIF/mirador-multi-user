import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { ExplorePage } from '../ExplorePage';
import { fetchExplore } from '../api/exploreApi.ts';
import { usePublishSettings } from '../../../utils/customHooks/usePublishSettings.ts';

vi.mock('../api/exploreApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/exploreApi.ts')>()),
  fetchExplore: vi.fn(),
}));
vi.mock('../../../utils/customHooks/usePublishSettings.ts', () => ({
  usePublishSettings: vi.fn(),
}));

const card = (n: number, extra = {}) => ({
  hash: `hash${n}`,
  title: `Codex ${n}`,
  description: `Description ${n}`,
  authorName: 'Ana',
  tags: ['maps'],
  period: '1540',
  institution: 'BnF',
  rights: 'http://creativecommons.org/licenses/by/4.0/',
  publishedAt: '2026-02-01T00:00:00.000Z',
  thumbnailUrl: `/snapshots/hash${n}/thumbnail?v=1`,
  ...extra,
});

const renderPage = (exploreEnabled = true, url = '/explore') => {
  vi.mocked(usePublishSettings).mockReturnValue({
    publishAllowed: true,
    exploreEnabled,
    isLoading: false,
  });
  renderWithProviders(
    <MemoryRouter initialEntries={[url]}>
      <ExplorePage />
    </MemoryRouter>,
  );
};

describe('ExplorePage', () => {
  beforeEach(() => {
    vi.mocked(fetchExplore).mockReset();
  });

  it('says Explore is off and calls nothing when the instance turned it off', () => {
    renderPage(false);
    expect(
      screen.getByText('Explore is not available on this instance.'),
    ).toBeTruthy();
    expect(fetchExplore).not.toHaveBeenCalled();
  });

  it('shows cards linking to the public snapshot page, with thumbnail and rights', async () => {
    vi.mocked(fetchExplore).mockResolvedValue({
      items: [card(1), card(2, { rights: null, tags: [] })],
      total: 2,
      page: 1,
      pageSize: 24,
    });
    renderPage(true, '/explore?q=river&tag=maps');
    await screen.findByText('Codex 1');
    expect(fetchExplore).toHaveBeenCalledWith({
      page: 1,
      q: 'river',
      tag: 'maps',
    });
    const link = screen.getByRole('link', { name: 'Open Codex 1' });
    expect(link.getAttribute('href')).toBe('/mirador/hash1/workspace.json');
    const img = link.querySelector('img');
    expect(img?.getAttribute('src')).toMatch(
      /\/snapshots\/hash1\/thumbnail\?v=1$/,
    );
    expect(screen.getAllByText('Ana · 1540 · BnF')).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Rights' })).toHaveLength(1);
    expect(screen.getByText('2 published projects')).toBeTruthy();
    expect(screen.getByText('Tag: maps')).toBeTruthy();
    // Each card can be reported (moderation).
    expect(screen.getAllByRole('button', { name: 'Report' })).toHaveLength(2);
  });

  it('searches, filters by a tag and pages', async () => {
    vi.mocked(fetchExplore).mockResolvedValue({
      items: [card(1)],
      total: 30,
      page: 1,
      pageSize: 24,
    });
    renderPage();
    await screen.findByText('Codex 1');

    fireEvent.change(screen.getByRole('textbox', { name: /search/i }), {
      target: { value: 'tribute' },
    });
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() =>
      expect(fetchExplore).toHaveBeenLastCalledWith({
        page: 1,
        q: 'tribute',
        tag: '',
      }),
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Show projects tagged maps' }),
    );
    await waitFor(() =>
      expect(fetchExplore).toHaveBeenLastCalledWith({
        page: 1,
        q: 'tribute',
        tag: 'maps',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /page 2/i }));
    await waitFor(() =>
      expect(fetchExplore).toHaveBeenLastCalledWith({
        page: 2,
        q: 'tribute',
        tag: 'maps',
      }),
    );
  });

  it('says when nothing matches, and when the listing fails', async () => {
    vi.mocked(fetchExplore).mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      pageSize: 24,
    });
    renderPage(true, '/explore?q=zzz');
    expect(
      await screen.findByText('No published project matches this search.'),
    ).toBeTruthy();
  });

  it('shows an error when the listing fails', async () => {
    vi.mocked(fetchExplore).mockRejectedValue(new Error('boom'));
    renderPage();
    expect(
      await screen.findByText(
        'The published projects could not be loaded. Try again later.',
      ),
    ).toBeTruthy();
  });
});
