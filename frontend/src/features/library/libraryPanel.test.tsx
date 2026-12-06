import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils.tsx';
import type { Media } from '../media/types/types.ts';
import type { Manifest } from '../manifest/types/types.ts';
import type { User } from '../auth/types/types.ts';
import type { UserGroup } from '../user-group/types/types.ts';

vi.stubEnv('VITE_CADDY_URL', 'http://files.test');
vi.mock('../../utils/customHooks/useAdminSettings.ts', () => ({
  useAdminSettings: () => ({ data: undefined }),
}));
vi.mock('../manifest/customHooks/useFetchManifestThumbnails.ts', () => ({
  useFetchThumbnails: () => ({
    thumbnailUrls: [],
    fetchThumbnails: async () => undefined,
  }),
}));
const mentionToAssistant = vi.fn();
vi.mock('../assistant/mentionBridge.ts', () => ({
  mentionToAssistant: (...args: unknown[]) => mentionToAssistant(...args),
}));
const requestManifestCreation = vi.fn();
vi.mock('./libraryBridge.ts', () => ({
  requestManifestCreation: () => requestManifestCreation(),
}));

import { LibraryPanel } from './LibraryPanel.tsx';

const media = (
  id: number,
  title: string,
  mediaTypes: string,
  updated: string,
): Media =>
  ({
    id,
    title,
    mediaTypes,
    hash: `h${id}`,
    path: `${title}.jpg`,
    updated_at: updated,
  }) as unknown as Media;

const MEDIAS = [
  media(1, 'Beta plate', 'image', '2026-01-02'),
  media(2, 'alpha plate', 'image', '2026-03-01'),
  media(3, 'Interview', 'video', '2026-02-01'),
  media(4, 'Notes', 'other', '2026-01-01'),
];
const MANIFESTS = [
  {
    id: 8,
    title: 'Codex Xolotl',
    hash: 'm8',
    path: 'manifest.json',
    updated_at: '2026-01-01',
  },
] as unknown as Manifest[];

const writeText = vi.fn(async () => undefined);
const fetchMedia = vi.fn();

const renderLibrary = (medias: Media[] = MEDIAS, canMention = true) =>
  renderWithProviders(
    <LibraryPanel
      medias={medias}
      manifests={MANIFESTS}
      user={{ id: 1 } as unknown as User}
      userPersonalGroup={{ id: 1 } as unknown as UserGroup}
      fetchMediaForUser={fetchMedia}
      fetchManifestForUser={() => undefined}
      canMention={canMention}
    />,
  );

const titles = () =>
  screen
    .getAllByTestId('library-item')
    .map((item) => within(item).getAllByText(/./)[0].textContent);

// Some test environments (CI) have no localStorage: use an in-memory one.
const memoryStorage = (() => {
  let items: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in items ? items[key] : null),
    setItem: (key: string, value: string) => {
      items[key] = String(value);
    },
    removeItem: (key: string) => {
      delete items[key];
    },
    clear: () => {
      items = {};
    },
  };
})();

describe('Library panel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
    });
    window.localStorage.clear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
  });

  it('filters media by type with counted chips, and by search', () => {
    renderLibrary();
    expect(fetchMedia).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'All 4' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Images 2' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Videos 1' }));
    expect(titles()).toEqual(['Interview']);
    fireEvent.click(screen.getByRole('button', { name: 'All 4' }));
    fireEvent.change(screen.getByLabelText('Search media…'), {
      target: { value: 'plate' },
    });
    expect(titles()).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: 'Videos 0' }),
    ).toBeInTheDocument();
  });

  it('sorts recent first or by name, and remembers the list view', () => {
    renderLibrary();
    expect(titles()).toEqual([
      'alpha plate',
      'Interview',
      'Beta plate',
      'Notes',
    ]);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sort' }));
    fireEvent.click(screen.getByRole('option', { name: 'Name' }));
    expect(titles()).toEqual([
      'alpha plate',
      'Beta plate',
      'Interview',
      'Notes',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(screen.getAllByText(/Image · /)).toHaveLength(2);
    expect(
      JSON.parse(window.localStorage.getItem('mmu.library.prefs')!),
    ).toEqual({ tab: 'media', sort: 'name', view: 'list' });
  });

  it('shows more items at the end of the list', () => {
    const many = Array.from({ length: 35 }, (_, i) =>
      media(100 + i, `Plate ${i}`, 'image', '2026-01-01'),
    );
    renderLibrary(many);
    expect(screen.getAllByTestId('library-item')).toHaveLength(30);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByTestId('library-item')).toHaveLength(35);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('copies a media link, for the annotation editor too, and drags it', async () => {
    renderLibrary();
    const tile = screen.getAllByTestId('library-item')[0];
    fireEvent.click(within(tile).getByRole('button', { name: 'Copy link' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        'http://files.test/h2/alpha plate.jpg',
      ),
    );
    fireEvent.click(
      within(tile).getByRole('button', { name: /Use in an annotation/ }),
    );
    expect(writeText).toHaveBeenCalledTimes(2);

    const setData = vi.fn();
    fireEvent.dragStart(tile, { dataTransfer: { setData } });
    expect(setData).toHaveBeenCalledWith(
      'text/uri-list',
      'http://files.test/h2/alpha plate.jpg',
    );
  });

  it('mentions a media or a manifest to the assistant', () => {
    renderLibrary();
    const tile = screen.getAllByTestId('library-item')[0];
    fireEvent.click(
      within(tile).getByRole('button', { name: 'Mention to the assistant' }),
    );
    expect(mentionToAssistant).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'media', id: '2', label: 'alpha plate' }),
    );

    fireEvent.click(screen.getByRole('tab', { name: /Manifests/ }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Mention to the assistant' }),
    );
    expect(mentionToAssistant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: 'manifest',
        id: '8',
        label: 'Codex Xolotl',
      }),
    );
  });

  it('has no mention action without the assistant', () => {
    renderLibrary(MEDIAS, false);
    expect(
      screen.queryByRole('button', { name: 'Mention to the assistant' }),
    ).toBeNull();
  });

  it('adds manifests from its + Add menu', () => {
    renderLibrary();
    fireEvent.click(screen.getByRole('tab', { name: /Manifests/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(
      screen.getByRole('menuitem', { name: 'Import a manifest file' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'Link a manifest by URL' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Create a manifest' }),
    );
    expect(requestManifestCreation).toHaveBeenCalled();
  });
});
