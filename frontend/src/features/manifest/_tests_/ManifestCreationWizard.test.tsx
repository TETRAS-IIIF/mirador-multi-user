import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManifestCreationWizard } from '../component/ManifestCreationWizard.tsx';
import { Media } from '../../media/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { MEDIA_DRAG_TYPE } from '../utils/mediaToCanvas.ts';
import { FakeImage, next, renderWizard, t } from './wizardTestUtils.tsx';

vi.mock('../../media/utils/utils', () => ({
  getPeerTubeThumbnailUrl: vi.fn(),
  getPeerTubeVideoID: vi.fn(),
  getYoutubeJson: vi.fn(),
  isPeerTubeVideo: vi.fn(async () => false),
  isRawVideo: vi.fn(() => false),
  isYouTubeVideo: vi.fn(() => false),
}));

vi.mock('../../../utils/customHooks/useAdminSettings.ts', () => ({
  useAdminSettings: () => ({ data: undefined }),
}));

const createMedia = vi.hoisted(() => vi.fn());
vi.mock('../../media/api/createMedia.ts', () => ({
  createMedia,
  MediaUploadError: class extends Error {},
}));

vi.stubEnv('VITE_CADDY_URL', 'http://caddy');

const media = (id: number, title: string, mediaTypes = MEDIA_TYPES.IMAGE) =>
  ({
    id,
    title,
    hash: `h${id}`,
    path: title,
    url: '',
    mediaTypes,
  }) as unknown as Media;

const library = [
  media(1, 'p01.jpg'),
  media(2, 'p02.jpg'),
  media(3, 'p03.jpg'),
  media(4, 'notes.pdf', MEDIA_TYPES.OTHER),
];

const labels = () =>
  screen
    .getAllByRole('textbox', { name: 'canvasLabel' })
    .map((input) => (input as HTMLInputElement).value);

const pick = async (
  user: ReturnType<typeof userEvent.setup>,
  titles: string[],
) => {
  for (const title of titles)
    await user.click(screen.getByRole('checkbox', { name: title }));
};

const finish = async (
  user: ReturnType<typeof userEvent.setup>,
  title: string,
) => {
  await next(user);
  await user.click(screen.getByRole('textbox', { name: 'manifestTitle' }));
  await user.paste(title);
  await next(user);
  await next(user);
  const create = screen.getByRole('button', { name: 'manifestWizard.create' });
  await waitFor(() => expect(create).toBeEnabled());
  await user.click(create);
};

describe('ManifestCreationWizard', { timeout: 60_000 }, () => {
  beforeEach(() => {
    vi.stubGlobal('Image', FakeImage);
    createMedia.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('goes step by step and keeps everything when going back', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard(
      <ManifestCreationWizard handleSubmit={vi.fn()} t={t} medias={library} />,
    );
    const nextButton = screen.getByRole('button', {
      name: 'manifestWizard.next',
    });
    expect(nextButton).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'manifestWizard.back' }),
    ).toBeDisabled();
    // Only images and videos can go on a canvas.
    expect(screen.queryByRole('checkbox', { name: 'notes.pdf' })).toBeNull();

    await pick(user, ['p01.jpg', 'p02.jpg']);
    expect(nextButton).toBeEnabled();
    await next(user);
    // One canvas per media, labelled after the file name.
    expect(labels()).toEqual(['p01', 'p02']);
    const second = screen.getAllByRole('textbox', { name: 'canvasLabel' })[1];
    await user.clear(second);
    await user.click(second);
    await user.paste('Folio 2');

    await next(user);
    // No title: cannot go on.
    expect(
      screen.getByRole('button', { name: 'manifestWizard.next' }),
    ).toBeDisabled();
    await user.click(screen.getByRole('textbox', { name: 'manifestTitle' }));
    await user.paste('Codex');

    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.back' }),
    );
    expect(labels()).toEqual(['p01', 'Folio 2']);
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.back' }),
    );
    expect(screen.getByRole('checkbox', { name: 'p01.jpg' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'p03.jpg' })).not.toBeChecked();
    await next(user);
    await next(user);
    expect(
      (
        screen.getByRole('textbox', {
          name: 'manifestTitle',
        }) as HTMLInputElement
      ).value,
    ).toBe('Codex');

    await next(user);
    const preview = screen.getByTestId('manifest-wizard-preview');
    expect(
      within(preview)
        .getAllByTestId('preview-canvas')
        .map((item) => item.textContent),
    ).toEqual(['1. p01', '2. Folio 2']);
  });

  it('unticking a media removes its canvas', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard(
      <ManifestCreationWizard handleSubmit={vi.fn()} t={t} medias={library} />,
    );
    await pick(user, ['p01.jpg', 'p02.jpg', 'p01.jpg']);
    await next(user);
    expect(labels()).toEqual(['p02']);
  });

  it('reorders with the Move up / Move down buttons', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard(
      <ManifestCreationWizard handleSubmit={vi.fn()} t={t} medias={library} />,
    );
    await pick(user, ['p01.jpg', 'p02.jpg', 'p03.jpg']);
    await next(user);
    expect(
      screen.getByRole('button', { name: 'manifestWizard.moveCanvasUp:1' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'manifestWizard.moveCanvasDown:3' }),
    ).toBeDisabled();
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.moveCanvasDown:1' }),
    );
    expect(labels()).toEqual(['p02', 'p01', 'p03']);
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.moveCanvasUp:3' }),
    );
    expect(labels()).toEqual(['p02', 'p03', 'p01']);
    expect(screen.getByTestId('canvas-list-status').textContent).toBe(
      'manifestWizard.canvasMoved:2',
    );
  });

  it('reorders with the keyboard (Alt+Up / Alt+Down)', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard(
      <ManifestCreationWizard handleSubmit={vi.fn()} t={t} medias={library} />,
    );
    await pick(user, ['p01.jpg', 'p02.jpg', 'p03.jpg']);
    await next(user);
    const [first] = screen.getAllByRole('textbox', { name: 'canvasLabel' });
    first.focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(labels()).toEqual(['p02', 'p01', 'p03']);
    // The focus stays in the moved canvas: move it again.
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(labels()).toEqual(['p02', 'p03', 'p01']);
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(labels()).toEqual(['p02', 'p01', 'p03']);
  });

  it('keeps each canvas its own after a remove', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard(
      <ManifestCreationWizard handleSubmit={vi.fn()} t={t} medias={library} />,
    );
    await pick(user, ['p01.jpg', 'p02.jpg', 'p03.jpg']);
    await next(user);
    const label3 = screen.getAllByRole('textbox', { name: 'canvasLabel' })[2];
    await user.click(label3);
    await user.click(screen.getByRole('button', { name: 'canvasRemoving:1' }));
    expect(labels()).toEqual(['p02', 'p03']);
    // The same input element (same canvas, same React key) is still there.
    expect(screen.getAllByRole('textbox', { name: 'canvasLabel' })[1]).toBe(
      label3,
    );
    // Moves follow the canvas, not a stale position.
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.moveCanvasDown:1' }),
    );
    expect(labels()).toEqual(['p03', 'p02']);
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.back' }),
    );
    expect(screen.getByRole('checkbox', { name: 'p01.jpg' })).not.toBeChecked();
  });

  it('replaces a canvas media with one dropped from the Media panel', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard(
      <ManifestCreationWizard handleSubmit={vi.fn()} t={t} medias={library} />,
    );
    await pick(user, ['p01.jpg']);
    await next(user);
    const dragged = JSON.stringify({
      id: 9,
      title: 'map.png',
      url: 'http://caddy/h9/map.png',
      type: MEDIA_TYPES.IMAGE,
    });
    const dataTransfer = {
      types: [MEDIA_DRAG_TYPE, 'text/uri-list'],
      getData: (type: string) =>
        type === MEDIA_DRAG_TYPE ? dragged : 'http://caddy/h9/map.png',
    };
    fireEvent.drop(screen.getByTestId('canvas-item'), { dataTransfer });
    await waitFor(() =>
      expect(
        (screen.getByRole('textbox', { name: 'mediaLink' }) as HTMLInputElement)
          .value,
      ).toBe('http://caddy/h9/map.png'),
    );
    // Dropped below the list: a new canvas.
    fireEvent.drop(screen.getByTestId('canvas-list-drop-zone'), {
      dataTransfer,
    });
    await waitFor(() => expect(labels()).toEqual(['p01', 'map']));
  });

  it('uploads dropped files and adds them sorted by name', async () => {
    const user = userEvent.setup({ delay: null });
    const fetchMediaForUser = vi.fn();
    createMedia.mockImplementation(async ({ file }: { file: File }) => ({
      media: media(file.name === 'p10.jpg' ? 10 : 2, file.name),
    }));
    renderWizard(
      <ManifestCreationWizard
        handleSubmit={vi.fn()}
        t={t}
        medias={[]}
        userId={1}
        userPersonalGroup={{ id: 5 } as UserGroup}
        fetchMediaForUser={fetchMediaForUser}
      />,
    );
    const input = screen.getByTestId('media-file-input') as HTMLInputElement;
    await user.upload(input, [
      new File(['a'], 'p10.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'p2.jpg', { type: 'image/jpeg' }),
    ]);
    await waitFor(() => expect(createMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(fetchMediaForUser).toHaveBeenCalled());
    await next(user);
    expect(labels()).toEqual(['p2', 'p10']);
  });

  it('sends the canvases in order, without the form marks', async () => {
    const user = userEvent.setup({ delay: null });
    const handleSubmit = vi.fn(async () => undefined);
    renderWizard(
      <ManifestCreationWizard
        handleSubmit={handleSubmit}
        t={t}
        medias={library}
      />,
    );
    await pick(user, ['p01.jpg', 'p02.jpg', 'p03.jpg']);
    await next(user);
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.moveCanvasUp:3' }),
    );
    await finish(user, 'Codex');

    expect(handleSubmit).toHaveBeenCalledTimes(1);
    const [thumbnail, title, canvases] = handleSubmit.mock
      .calls[0] as unknown as [string, string, Record<string, unknown>[]];
    expect(thumbnail).toBe('');
    expect(title).toBe('Codex');
    expect(canvases).toEqual([
      {
        label: 'p01',
        media: [
          expect.objectContaining({
            value: 'http://caddy/h1/p01.jpg',
            type: MEDIA_TYPES.IMAGE,
            width: 4000,
            height: 3000,
          }),
        ],
      },
      {
        label: 'p03',
        media: [expect.objectContaining({ value: 'http://caddy/h3/p03.jpg' })],
      },
      {
        label: 'p02',
        media: [expect.objectContaining({ value: 'http://caddy/h2/p02.jpg' })],
      },
    ]);
  });

  it('keeps everything and offers Retry when the creation fails', async () => {
    const user = userEvent.setup({ delay: null });
    const handleSubmit = vi
      .fn()
      .mockRejectedValueOnce(new Error('400'))
      .mockResolvedValueOnce(undefined);
    renderWizard(
      <ManifestCreationWizard
        handleSubmit={handleSubmit}
        t={t}
        medias={library}
      />,
    );
    await pick(user, ['p01.jpg']);
    await next(user);
    await finish(user, 'Codex');
    expect(
      await screen.findByText('manifestWizard.createFailed'),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.retry' }),
    );
    expect(handleSubmit).toHaveBeenCalledTimes(2);
    expect(handleSubmit.mock.calls[1][1]).toBe('Codex');
  });

  it('asks before cancelling once something is chosen', async () => {
    const user = userEvent.setup({ delay: null });
    const onCancel = vi.fn();
    renderWizard(
      <ManifestCreationWizard
        handleSubmit={vi.fn()}
        t={t}
        medias={library}
        onCancel={onCancel}
      />,
    );
    await pick(user, ['p01.jpg']);
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.cancel' }),
    );
    expect(onCancel).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('opens at step 2 with the media chosen in the library, in that order', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard(
      <ManifestCreationWizard
        handleSubmit={vi.fn()}
        t={t}
        medias={library}
        initialMedias={[library[2], library[0]]}
      />,
    );
    expect(labels()).toEqual(['p03', 'p01']);
    // Back to step 1: they are the ones checked.
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.back' }),
    );
    expect(screen.getByRole('checkbox', { name: 'p03.jpg' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'p01.jpg' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'p02.jpg' })).not.toBeChecked();
  });
});
