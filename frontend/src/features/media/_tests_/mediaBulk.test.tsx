import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactElement, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import dayjs from 'dayjs';
import { MemoryRouter } from 'react-router-dom';
import { AllMedias } from '../component/AllMedias.tsx';
import { Media } from '../types/types.ts';
import { User } from '../../auth/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { MediaActionError } from '../api/bulkMedia.ts';
import { runWithLimit } from '../utils/bulkMedia.ts';
import {
  collectDroppedFiles,
  folderNameOf,
} from '../utils/collectDroppedFiles.ts';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options && 'tag' in options
        ? `${key}:${options.tag}${'count' in options ? `:${options.count}` : ''}${'title' in options ? `:${options.title}` : ''}`
        : options && 'count' in options
          ? `${key}:${options.count}`
          : options && 'title' in options
            ? `${key}:${options.title}`
            : key,
    i18n: { language: 'en' },
  }),
}));

const api = vi.hoisted(() => ({
  setMediaTags: vi.fn(),
  shareMediaWithGroup: vi.fn(),
  deleteMedia: vi.fn(),
  restoreMedia: vi.fn(),
}));
vi.mock('../api/bulkMedia.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/bulkMedia.ts')>()),
  ...api,
}));

const requestManifestCreation = vi.hoisted(() => vi.fn());
vi.mock('../../library/libraryBridge.ts', () => ({ requestManifestCreation }));

const lookingForUserGroups = vi.hoisted(() => vi.fn());
vi.mock('../../user-group/api/lookingForUserGroups.ts', () => ({
  lookingForUserGroups,
}));

// The card itself (MMUCard) is not under test here: its props are kept so
// that the handlers AllMedias gives it can be called.
const cardProps = vi.hoisted(() => ({}) as Record<number, any>);
vi.mock('../component/MediaCard.tsx', () => ({
  MediaCard: (props: { media: Media }) => {
    cardProps[props.media.id] = props;
    return <div>{props.media.title}</div>;
  },
}));

const sharingApi = vi.hoisted(() => ({
  updateAccessToMedia: vi.fn(),
  removeAccessToMedia: vi.fn(),
}));
vi.mock('../api/updateAccessToMedia.ts', () => ({
  updateAccessToMedia: sharingApi.updateAccessToMedia,
}));
vi.mock('../api/removeAccessToMedia.ts', () => ({
  removeAccessToMedia: sharingApi.removeAccessToMedia,
}));
vi.mock('../../../utils/customHooks/useAdminSettings.ts', () => ({
  useAdminSettings: () => ({ data: undefined }),
}));
vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});

const media = (
  id: number,
  title: string,
  updated: string,
  mediaTypes = MEDIA_TYPES.IMAGE,
  tags?: string[],
  rights = 'admin',
) =>
  ({
    rights,
    id,
    title,
    description: '',
    hash: '',
    url: `https://example.test/${title}`,
    mediaTypes,
    idCreator: 1,
    updated_at: dayjs(updated),
    tags,
  }) as unknown as Media;

const user = { id: 1 } as User;
const personalGroup = { id: 1, title: 'me' } as UserGroup;

/** The page's media list, as the app holds it. */
const latest = { medias: [] as Media[] };
const Page = ({ initial }: { initial: Media[] }) => {
  const [medias, setMedias] = useState(initial);
  useEffect(() => {
    latest.medias = medias;
  }, [medias]);
  return (
    <AllMedias
      user={user}
      userPersonalGroup={personalGroup}
      medias={medias}
      setMedias={setMedias}
      fetchMediaForUser={fetchMediaForUser}
    />
  );
};

/** The last toast with an Undo button, rendered so it can be clicked. */
const renderUndoToast = () => {
  const calls = vi.mocked(toast).mock.calls;
  const content = calls[calls.length - 1][0] as unknown as (shown: {
    id: string;
  }) => ReactElement;
  return render(content({ id: 'undo' }));
};

const fetchMediaForUser = vi.fn();

const renderPage = (initial: Media[]) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Page initial={initial} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

// Newest first (the default sort): b, a, c.
const library = () => [
  media(1, 'a.jpg', '2024-01-02', MEDIA_TYPES.IMAGE, ['old']),
  media(2, 'b.jpg', '2024-01-03'),
  media(3, 'c.pdf', '2024-01-01', MEDIA_TYPES.OTHER),
];

const check = (u: ReturnType<typeof userEvent.setup>, title: string) =>
  u.click(
    screen.getByRole('checkbox', { name: `mediaBulk.selectMedia:${title}` }),
  );

describe('media library bulk actions', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('selects with checkboxes, the whole page, and clears', async () => {
    const u = userEvent.setup({ delay: null });
    const many = Array.from({ length: 22 }, (_, i) =>
      media(
        i + 1,
        `m${i + 1}.jpg`,
        `2024-01-${String(1 + i).padStart(2, '0')}`,
      ),
    );
    renderPage(many);
    expect(screen.queryByText(/mediaBulk.selected/)).toBeNull();

    await check(u, 'm22.jpg');
    expect(screen.getByText('mediaBulk.selected:1')).toBeInTheDocument();

    // 20 per page (the default page size).
    await u.click(screen.getByRole('button', { name: 'mediaBulk.selectPage' }));
    expect(screen.getByText('mediaBulk.selected:20')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'mediaBulk.selectPage' }),
    ).toBeDisabled();

    await u.click(screen.getByRole('button', { name: 'mediaBulk.clear' }));
    expect(screen.queryByText(/mediaBulk.selected/)).toBeNull();
    expect(
      screen
        .getAllByRole('checkbox')
        .every((box) => !(box as HTMLInputElement).checked),
    ).toBe(true);
  });

  it('adds a tag, keeps the others, and reports a failure next to its media', async () => {
    const u = userEvent.setup({ delay: null });
    api.setMediaTags.mockImplementation(async (id: number) => {
      if (id === 2) throw new MediaActionError(403);
    });
    renderPage(library());

    await check(u, 'a.jpg');
    await check(u, 'b.jpg');
    await u.click(screen.getByRole('button', { name: 'mediaBulk.addTag' }));
    const dialog = screen.getByRole('dialog');
    await u.type(
      within(dialog).getByRole('textbox', { name: 'mediaBulk.tagLabel' }),
      ' Codex ',
    );
    await u.click(
      within(dialog).getByRole('button', { name: 'mediaBulk.addTagConfirm:2' }),
    );

    await waitFor(() => expect(api.setMediaTags).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.setMediaTags).toHaveBeenCalledWith(1, ['old', 'Codex']);
    expect(api.setMediaTags).toHaveBeenCalledWith(2, ['Codex']);
    // The tagged media shows its tags; the other one says why it failed.
    expect(await screen.findByText('Codex')).toBeInTheDocument();
    expect(screen.getByText('old')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'mediaBulk.errorForbidden',
    );
    expect(latest.medias.find((m) => m.id === 1)?.tags).toEqual([
      'old',
      'Codex',
    ]);
    expect(latest.medias.find((m) => m.id === 2)?.tags).toBeUndefined();
    // Both stay selected for the next action.
    expect(screen.getByText('mediaBulk.selected:2')).toBeInTheDocument();
  });

  it('shares the selection with a group, Reader by default', async () => {
    const u = userEvent.setup({ delay: null });
    lookingForUserGroups.mockResolvedValue([
      { user_group: { id: 7, title: 'Team' } },
    ]);
    api.shareMediaWithGroup.mockResolvedValue(undefined);
    renderPage(library());

    await check(u, 'a.jpg');
    await check(u, 'b.jpg');
    await u.click(screen.getByRole('button', { name: 'mediaBulk.share' }));
    const dialog = screen.getByRole('dialog');
    await u.type(
      within(dialog).getByRole('combobox', { name: 'searchUsersOrGroups' }),
      'Tea',
    );
    await u.click(await screen.findByRole('option', { name: 'Team' }));
    await u.click(
      within(dialog).getByRole('button', { name: 'mediaBulk.shareConfirm:2' }),
    );

    await waitFor(() =>
      expect(api.shareMediaWithGroup).toHaveBeenCalledTimes(2),
    );
    expect(api.shareMediaWithGroup).toHaveBeenCalledWith(1, 7, 'reader');
    expect(api.shareMediaWithGroup).toHaveBeenCalledWith(2, 7, 'reader');
  });

  it('deletes at once, keeps the failed ones, and offers Undo for the others', async () => {
    const u = userEvent.setup({ delay: null });
    api.deleteMedia.mockImplementation(async (id: number) => {
      if (id === 3) throw new MediaActionError(500);
    });
    api.restoreMedia.mockResolvedValue(undefined);
    renderPage(library());

    await check(u, 'a.jpg');
    await check(u, 'c.pdf');
    await u.click(screen.getByRole('button', { name: 'mediaBulk.delete' }));

    // No confirmation dialog: deleted media can be restored.
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(latest.medias.map((m) => m.id)).toEqual([2, 3]));
    expect(api.deleteMedia).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('a.jpg')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'mediaBulk.errorServer',
    );
    expect(screen.getByText('mediaBulk.selected:1')).toBeInTheDocument();

    // Undo restores only what was deleted, then reloads the list.
    const undoToast = renderUndoToast();
    expect(undoToast.getByTestId('undo-toast')).toHaveTextContent(
      'mediaBulk.deleteDone:1',
    );
    await u.click(undoToast.getByRole('button', { name: 'reviewUndo.undo' }));
    await waitFor(() => expect(fetchMediaForUser).toHaveBeenCalled());
    expect(api.restoreMedia).toHaveBeenCalledTimes(1);
    expect(api.restoreMedia).toHaveBeenCalledWith(1);
    expect(toast.success).toHaveBeenCalledWith('mediaBulk.restored:1');
  });

  it('says when a deleted media could not be restored', async () => {
    const u = userEvent.setup({ delay: null });
    api.deleteMedia.mockResolvedValue(undefined);
    api.restoreMedia.mockRejectedValue(new MediaActionError(404));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderPage(library());

    await check(u, 'b.jpg');
    await u.click(screen.getByRole('button', { name: 'mediaBulk.delete' }));
    await waitFor(() => expect(latest.medias.map((m) => m.id)).toEqual([1, 3]));

    const undoToast = renderUndoToast();
    await u.click(undoToast.getByRole('button', { name: 'reviewUndo.undo' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('mediaBulk.restoreFailed:1'),
    );
  });

  it('removes a tag with its chip, for editors only, with Undo', async () => {
    const u = userEvent.setup({ delay: null });
    api.setMediaTags.mockResolvedValue(undefined);
    renderPage([
      media(1, 'a.jpg', '2024-01-02', MEDIA_TYPES.IMAGE, ['Codex', 'old']),
      media(2, 'b.jpg', '2024-01-03', MEDIA_TYPES.IMAGE, ['Codex'], 'reader'),
    ]);

    // A reader sees the tag without a remove button.
    expect(
      screen.queryByTitle('mediaBulk.removeTagFrom:Codex:b.jpg'),
    ).toBeNull();
    await u.click(screen.getByTitle('mediaBulk.removeTagFrom:Codex:a.jpg'));

    await waitFor(() =>
      expect(latest.medias.find((m) => m.id === 1)?.tags).toEqual(['old']),
    );
    expect(api.setMediaTags).toHaveBeenCalledWith(1, ['old']);
    const undoToast = renderUndoToast();
    expect(undoToast.getByTestId('undo-toast')).toHaveTextContent(
      'mediaBulk.tagRemoved:Codex:1',
    );
    await u.click(undoToast.getByRole('button', { name: 'reviewUndo.undo' }));
    await waitFor(() =>
      expect(latest.medias.find((m) => m.id === 1)?.tags).toEqual([
        'Codex',
        'old',
      ]),
    );
    expect(api.setMediaTags).toHaveBeenLastCalledWith(1, ['Codex', 'old']);
  });

  it('removes a tag chosen among the selection from the media that have it', async () => {
    const u = userEvent.setup({ delay: null });
    api.setMediaTags.mockResolvedValue(undefined);
    renderPage([
      media(1, 'a.jpg', '2024-01-02', MEDIA_TYPES.IMAGE, ['Codex', 'old']),
      media(2, 'b.jpg', '2024-01-03', MEDIA_TYPES.IMAGE, ['codex']),
      media(3, 'c.jpg', '2024-01-01', MEDIA_TYPES.IMAGE),
    ]);

    await check(u, 'c.jpg');
    // Nothing to remove from a media without tags.
    expect(
      screen.getByRole('button', { name: 'mediaBulk.removeTag' }),
    ).toBeDisabled();
    await check(u, 'a.jpg');
    await check(u, 'b.jpg');
    await u.click(screen.getByRole('button', { name: 'mediaBulk.removeTag' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('mediaBulk.removeTagTitle:3');
    await u.click(within(dialog).getByRole('combobox'));
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    // Each tag once, whatever its case (as spelled by the first media listed).
    expect(options).toEqual(['codex', 'old']);
    await u.click(screen.getByRole('option', { name: 'codex' }));
    await u.click(
      within(dialog).getByRole('button', {
        name: 'mediaBulk.removeTagConfirm',
      }),
    );

    await waitFor(() => expect(api.setMediaTags).toHaveBeenCalledTimes(2));
    expect(api.setMediaTags).toHaveBeenCalledWith(1, ['old']);
    expect(api.setMediaTags).toHaveBeenCalledWith(2, []);
    await waitFor(() =>
      expect(latest.medias.find((m) => m.id === 2)?.tags).toEqual([]),
    );
    expect(renderUndoToast().getByTestId('undo-toast')).toHaveTextContent(
      'mediaBulk.tagRemoved:codex:2',
    );
  });

  it('reports a refused rights change and puts the selector back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sharingApi.updateAccessToMedia.mockRejectedValue(
      Object.assign(new Error('Media rights change failed (403)'), {
        status: 403,
      }),
    );
    sharingApi.removeAccessToMedia.mockRejectedValue(
      Object.assign(new Error('Media access removal failed (500)'), {
        status: 500,
      }),
    );
    renderPage(library());

    const card = cardProps[1];
    await expect(
      card.handleChangeRights({ id: 7, title: 'Team' }, 'editor', 1, {}),
    ).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledTimes(1);
    await card.handleRemoveAccessToMedia(1, 7);
    expect(toast.error).toHaveBeenCalledTimes(2);
    expect(fetchMediaForUser).toHaveBeenCalled();
  });

  it('opens the wizard with the selected images, in the list order', async () => {
    const u = userEvent.setup({ delay: null });
    renderPage(library());

    // Clicked a then b; the list shows b first.
    await check(u, 'a.jpg');
    await check(u, 'b.jpg');
    await check(u, 'c.pdf');
    await u.click(
      screen.getByRole('button', { name: 'mediaBulk.createManifest' }),
    );

    expect(requestManifestCreation).toHaveBeenCalledTimes(1);
    const sent = requestManifestCreation.mock.calls[0][0] as Media[];
    // The PDF cannot be a canvas: left out.
    expect(sent.map((m) => m.id)).toEqual([2, 1]);
  });
});

describe('runWithLimit', () => {
  it('runs a few at a time and gives each item its result', async () => {
    let running = 0;
    let most = 0;
    const results = await runWithLimit(
      [1, 2, 3, 4, 5, 6],
      async (n) => {
        running++;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        if (n % 3 === 0) throw new Error('no');
      },
      2,
    );
    expect(most).toBe(2);
    expect(results.map((r) => [r.item, r.ok])).toEqual([
      [1, true],
      [2, true],
      [3, false],
      [4, true],
      [5, true],
      [6, false],
    ]);
  });
});

describe('folderNameOf', () => {
  it('reads the folder picked with the folder input', () => {
    const file = new File(['x'], 'p01.jpg');
    Object.defineProperty(file, 'webkitRelativePath', {
      value: 'Codex/vol1/p01.jpg',
    });
    expect(folderNameOf(file)).toBe('Codex');
    expect(folderNameOf(new File(['x'], 'single.jpg'))).toBeNull();
  });

  it('remembers the folder a dropped file came from', async () => {
    const inner = new File(['x'], 'p02.jpg');
    const loose = new File(['x'], 'loose.jpg');
    const fileEntry = (file: File) => ({
      isFile: true,
      isDirectory: false,
      name: file.name,
      file: (ok: (f: File) => void) => ok(file),
    });
    const sub = {
      isFile: false,
      isDirectory: true,
      name: 'vol1',
      createReader: () => {
        let done = false;
        return {
          readEntries: (ok: (e: unknown[]) => void) => {
            ok(done ? [] : [fileEntry(inner)]);
            done = true;
          },
        };
      },
    };
    const top = {
      isFile: false,
      isDirectory: true,
      name: 'Codex',
      createReader: () => {
        let done = false;
        return {
          readEntries: (ok: (e: unknown[]) => void) => {
            ok(done ? [] : [sub]);
            done = true;
          },
        };
      },
    };
    const files = await collectDroppedFiles({
      items: [top, fileEntry(loose)].map((entry) => ({
        kind: 'file',
        webkitGetAsEntry: () => entry,
      })),
      files: [],
    } as unknown as DataTransfer);
    expect(files).toEqual([inner, loose]);
    expect(folderNameOf(inner)).toBe('Codex');
    expect(folderNameOf(loose)).toBeNull();
  });
});

describe('empty media page', { timeout: 30_000 }, () => {
  it('says what media are for and offers to upload some', () => {
    renderPage([]);
    expect(screen.getByText('emptyState.media')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'emptyState.uploadMedia' }),
    ).toBeInTheDocument();
  });

  it('offers to clear a search that hides every media', async () => {
    const u = userEvent.setup({ delay: null });
    renderPage(library());
    const search = screen.getByLabelText('filterMedia');
    await u.type(search, 'nothing like this');
    expect(
      await screen.findByText('emptyState.mediaFiltered'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'emptyState.uploadMedia' }),
    ).toBeNull();

    await u.click(
      screen.getByRole('button', { name: 'emptyState.clearFilters' }),
    );
    // The search lives in the URL: the router applies it after the click.
    await waitFor(() =>
      expect(screen.queryByText('emptyState.mediaFiltered')).toBeNull(),
    );
    expect(screen.getByLabelText('filterMedia')).toHaveValue('');
    expect(
      screen.getByRole('checkbox', { name: 'mediaBulk.selectMedia:a.jpg' }),
    ).toBeInTheDocument();
  });

  it('hides the bulk actions in the table view (no row checkboxes there)', async () => {
    const u = userEvent.setup({ delay: null });
    renderPage(library());
    expect(screen.getByText('mediaBulk.selectPage')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'metadataTable.open' }));
    expect(screen.queryByText('mediaBulk.selectPage')).toBeNull();
  });
});
