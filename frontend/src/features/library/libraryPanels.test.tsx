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

vi.mock('../manifest/component/ManifestPreviewDialog.tsx', () => ({
  ManifestPreviewDialog: ({ manifest }: { manifest: { id: string } }) => (
    <div role="dialog">{`preview of ${manifest.id}`}</div>
  ),
}));

import { DOUBLE_CLICK_DELAY } from './LibraryParts.tsx';
import { MediaLibrary } from '../media/component/MediaLibrary.tsx';
import { ManifestLibrary } from '../manifest/component/ManifestLibrary.tsx';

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

const renderMedia = (medias: Media[] = MEDIAS, canMention = true) =>
  renderWithProviders(
    <MediaLibrary
      medias={medias}
      user={{ id: 1 } as unknown as User}
      userPersonalGroup={{ id: 1 } as unknown as UserGroup}
      fetchMediaForUser={fetchMedia}
      canMention={canMention}
    />,
  );

const renderManifests = (manifests: Manifest[] = MANIFESTS) =>
  renderWithProviders(
    <ManifestLibrary
      manifests={manifests}
      user={{ id: 1 } as unknown as User}
      userPersonalGroup={{ id: 1 } as unknown as UserGroup}
      fetchManifestForUser={() => undefined}
      canMention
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

describe('Media and Manifests panels', () => {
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
    renderMedia();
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
    renderMedia();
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
      JSON.parse(window.localStorage.getItem('mmu.library.prefs.media')!),
    ).toEqual({ sort: 'name', view: 'list' });
    expect(window.localStorage.getItem('mmu.library.prefs.manifests')).toBe(
      null,
    );
  });

  it('keeps the sort and view of each panel apart', () => {
    window.localStorage.setItem(
      'mmu.library.prefs.media',
      JSON.stringify({ sort: 'name', view: 'list' }),
    );
    renderManifests();
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent(
      'Recent first',
    );
    expect(screen.getByRole('button', { name: 'Grid view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('starts from the former Library choice', () => {
    window.localStorage.setItem(
      'mmu.library.prefs',
      JSON.stringify({ tab: 'manifests', sort: 'name', view: 'list' }),
    );
    renderManifests();
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent(
      'Name',
    );
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('shows more items at the end of the list', () => {
    const many = Array.from({ length: 35 }, (_, i) =>
      media(100 + i, `Plate ${i}`, 'image', '2026-01-01'),
    );
    renderMedia(many);
    expect(screen.getAllByTestId('library-item')).toHaveLength(30);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByTestId('library-item')).toHaveLength(35);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('copies a media link, for the annotation editor too, and drags it', async () => {
    renderMedia();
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

  /** Longer than the wait for a second click. */
  const afterTheClick = () =>
    new Promise((resolve) => setTimeout(resolve, DOUBLE_CLICK_DELAY + 100));
  /** What a browser sends for a double-click. */
  const doubleClick = (element: HTMLElement) => {
    fireEvent.click(element);
    fireEvent.click(element);
    fireEvent.doubleClick(element);
  };

  it.each(['Grid view', 'List view'])(
    'copies the link on a click on the thumbnail, previews on a double-click (%s)',
    async (view) => {
      renderMedia();
      fireEvent.click(screen.getByRole('button', { name: view }));
      const thumbnail = screen.getAllByTestId('library-thumbnail')[0];

      doubleClick(thumbnail);
      expect(document.querySelector('img[alt="alpha plate"]')).toHaveAttribute(
        'src',
        'http://files.test/h2/alpha plate.jpg',
      );
      await afterTheClick();
      expect(writeText).not.toHaveBeenCalled();

      fireEvent.click(thumbnail);
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          'http://files.test/h2/alpha plate.jpg',
        ),
      );
      expect(writeText).toHaveBeenCalledTimes(1);
    },
  );

  it('previews a manifest in the viewer on a double-click', async () => {
    const fetchJson = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            '@context': 'http://iiif.io/api/presentation/3/context.json',
            id: 'https://example.org/codex',
            type: 'Manifest',
            label: { en: ['Codex'] },
            items: [],
          }),
        ),
    );
    vi.stubGlobal('fetch', fetchJson);
    try {
      renderManifests();
      const thumbnail = screen.getByTestId('library-thumbnail');
      doubleClick(thumbnail);
      expect(await screen.findByRole('dialog')).toHaveTextContent(
        'preview of https://example.org/codex',
      );
      expect(fetchJson).toHaveBeenCalledWith(
        'http://files.test/m8/manifest.json',
      );
      await afterTheClick();
      expect(writeText).not.toHaveBeenCalled();

      fireEvent.click(thumbnail);
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          'http://files.test/m8/manifest.json',
        ),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('mentions a media or a manifest to the assistant', () => {
    renderMedia();
    const tile = screen.getAllByTestId('library-item')[0];
    fireEvent.click(
      within(tile).getByRole('button', { name: 'Mention to the assistant' }),
    );
    expect(mentionToAssistant).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'media', id: '2', label: 'alpha plate' }),
    );

    renderManifests();
    const manifestTile = within(screen.getByTestId('manifest-library'));
    fireEvent.click(
      manifestTile.getByRole('button', { name: 'Mention to the assistant' }),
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
    renderMedia(MEDIAS, false);
    expect(
      screen.queryByRole('button', { name: 'Mention to the assistant' }),
    ).toBeNull();
  });

  it('adds manifests from its + Add menu', () => {
    renderManifests();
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

  it('with no media, says what they are for and offers to upload', () => {
    renderMedia([]);
    expect(screen.getByText(/Media are the images/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Upload media' }),
    ).toBeInTheDocument();
  });

  it('clears the search and type filter that hide every media', () => {
    renderMedia();
    fireEvent.click(screen.getByRole('button', { name: 'Videos 1' }));
    fireEvent.change(screen.getByLabelText('Search media…'), {
      target: { value: 'plate' },
    });
    expect(
      screen.getByText('No media matches your search or filters.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(titles()).toHaveLength(4);
  });

  it('with no manifest, leads to the wizard', () => {
    renderManifests([]);
    expect(screen.getByText(/A manifest lists, in order/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Create your first manifest' }),
    );
    expect(requestManifestCreation).toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Add a manifest from its link' }),
    ).toBeInTheDocument();
  });
});
