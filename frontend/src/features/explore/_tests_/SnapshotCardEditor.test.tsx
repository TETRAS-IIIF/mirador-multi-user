import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { SnapshotCardEditor } from '../components/SnapshotCardEditor';
import {
  ExploreApiError,
  getSnapshotCard,
  setSnapshotListing,
  setSnapshotThumbnailFromUrl,
  SnapshotCardView,
  updateSnapshotCard,
  uploadSnapshotThumbnail,
} from '../api/exploreApi.ts';

vi.mock('../api/exploreApi.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/exploreApi.ts')>()),
  getSnapshotCard: vi.fn(),
  updateSnapshotCard: vi.fn(),
  setSnapshotListing: vi.fn(),
  uploadSnapshotThumbnail: vi.fn(),
  setSnapshotThumbnailFromUrl: vi.fn(),
  fetchOwnerThumbnail: vi.fn().mockResolvedValue('blob:thumb'),
}));

let nextId = 100;
const view = (extra: Partial<SnapshotCardView> = {}): SnapshotCardView => ({
  id: nextId,
  hash: 'abc',
  title: 'Snap',
  card: {
    description: null,
    tags: null,
    period: null,
    institution: null,
    authorName: null,
    rights: null,
  },
  defaulted: [],
  listed: false,
  termsAcceptedAt: null,
  publishedAt: null,
  moderation: 'ok',
  hasContent: true,
  hasThumbnail: false,
  thumbnailUrl: null,
  thumbnailCandidates: [],
  exploreEnabled: true,
  ...extra,
});

const renderEditor = (initial: SnapshotCardView, listingLocked = false) => {
  vi.mocked(getSnapshotCard).mockResolvedValue(initial);
  renderWithProviders(
    <SnapshotCardEditor
      snapshotId={initial.id}
      listingLocked={listingLocked}
    />,
  );
  return screen.findByTestId('snapshot-card-editor');
};

const listButton = () =>
  screen.getByRole('button', {
    name: 'Listed in Explore',
  }) as HTMLButtonElement;
const checklistItem = (name: RegExp) =>
  within(screen.getByTestId('listing-requirements')).getByRole('button', {
    name,
  });

describe('SnapshotCardEditor', () => {
  beforeEach(() => {
    nextId += 1;
    vi.mocked(updateSnapshotCard).mockReset();
    vi.mocked(setSnapshotListing).mockReset();
    vi.mocked(uploadSnapshotThumbnail).mockReset();
    vi.mocked(setSnapshotThumbnailFromUrl).mockReset();
  });

  it('needs a description, a thumbnail and the terms box before listing', async () => {
    await renderEditor(view());
    expect(listButton().disabled).toBe(true);
    expect(checklistItem(/^Description: missing/)).toBeTruthy();
    expect(checklistItem(/^Thumbnail: missing/)).toBeTruthy();
    expect(checklistItem(/^Right to publish: missing/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'A codex' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'I have the right to publish this content',
      }),
    );
    expect(checklistItem(/^Description: done/)).toBeTruthy();
    expect(checklistItem(/^Right to publish: done/)).toBeTruthy();
    expect(checklistItem(/^Thumbnail: missing/)).toBeTruthy();
    expect(listButton().disabled).toBe(true);
  });

  it('moves the focus to the field of a checklist item', async () => {
    await renderEditor(view());
    fireEvent.click(checklistItem(/^Description/));
    expect(document.activeElement).toBe(screen.getByLabelText('Description'));
    fireEvent.click(checklistItem(/^Right to publish/));
    expect(document.activeElement).toBe(
      screen.getByRole('checkbox', {
        name: 'I have the right to publish this content',
      }),
    );
    fireEvent.click(checklistItem(/^Thumbnail/));
    expect(document.activeElement?.textContent).toContain('Thumbnail');
  });

  it('locks the listing of a snapshot taken down by an admin', async () => {
    await renderEditor(
      view({
        card: { ...view().card, description: 'Saved' },
        hasThumbnail: true,
        termsAcceptedAt: '2026-12-01T00:00:00.000Z',
        moderation: 'taken_down',
      }),
      true,
    );
    expect(listButton().disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Link only' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.queryByTestId('listing-requirements')).toBeNull();
  });

  it('saves the card, then lists with the terms accepted', async () => {
    const ready = view({
      card: { ...view().card, description: 'Saved' },
      hasThumbnail: true,
      thumbnailUrl: '/explore/snapshots/1/thumbnail?v=1',
    });
    vi.mocked(updateSnapshotCard).mockResolvedValue(ready);
    vi.mocked(setSnapshotListing).mockResolvedValue({
      ...ready,
      listed: true,
      termsAcceptedAt: '2026-12-01T00:00:00.000Z',
    });
    await renderEditor(ready);
    fireEvent.change(screen.getByLabelText('Tags'), {
      target: { value: 'maps, , history ' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'I have the right to publish this content',
      }),
    );
    fireEvent.click(listButton());
    await waitFor(() =>
      expect(setSnapshotListing).toHaveBeenCalledWith(ready.id, {
        listed: true,
        termsAccepted: true,
      }),
    );
    expect(updateSnapshotCard).toHaveBeenCalledWith(
      ready.id,
      expect.objectContaining({
        description: 'Saved',
        tags: ['maps', 'history'],
      }),
    );
    await waitFor(() =>
      expect(listButton().getAttribute('aria-pressed')).toBe('true'),
    );
  });

  it('shows what the server says is missing', async () => {
    const ready = view({
      card: { ...view().card, description: 'Saved' },
      hasThumbnail: true,
      termsAcceptedAt: '2026-12-01T00:00:00.000Z',
    });
    vi.mocked(setSnapshotListing).mockRejectedValue(
      new ExploreApiError(400, 'needs', { missing: ['thumbnail'] }),
    );
    await renderEditor(ready);
    fireEvent.click(listButton());
    expect(
      await screen.findByText(
        /To list this snapshot in Explore, it needs: a thumbnail/,
      ),
    ).toBeTruthy();
  });

  it('offers the project images and an upload as thumbnail', async () => {
    const initial = view({
      thumbnailCandidates: ['https://example.org/a.jpg'],
    });
    vi.mocked(setSnapshotThumbnailFromUrl).mockResolvedValue({
      ...initial,
      hasThumbnail: true,
    });
    vi.mocked(uploadSnapshotThumbnail).mockResolvedValue({
      ...initial,
      hasThumbnail: true,
    });
    await renderEditor(initial);
    fireEvent.click(
      screen.getByRole('button', { name: 'Use image 1 as thumbnail' }),
    );
    await waitFor(() =>
      expect(setSnapshotThumbnailFromUrl).toHaveBeenCalledWith(
        initial.id,
        'https://example.org/a.jpg',
      ),
    );
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    fireEvent.change(screen.getByTestId('thumbnail-upload'), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(uploadSnapshotThumbnail).toHaveBeenCalledWith(initial.id, file),
    );
  });

  it('keeps what is typed when the thumbnail changes', async () => {
    const initial = view({
      thumbnailCandidates: ['https://example.org/a.jpg'],
    });
    vi.mocked(setSnapshotThumbnailFromUrl).mockResolvedValue({
      ...view({ thumbnailCandidates: ['https://example.org/a.jpg'] }),
      hasThumbnail: true,
    });
    await renderEditor(initial);
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Typed, not saved' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Use image 1 as thumbnail' }),
    );
    await waitFor(() =>
      expect(checklistItem(/^Thumbnail: done/)).toBeTruthy(),
    );
    expect(
      (screen.getByLabelText('Description') as HTMLTextAreaElement).value,
    ).toBe('Typed, not saved');
  });

  it('says in one line that Explore is off on the instance', async () => {
    vi.mocked(getSnapshotCard).mockResolvedValue(
      view({ exploreEnabled: false }),
    );
    renderWithProviders(<SnapshotCardEditor snapshotId={nextId} />);
    expect(
      await screen.findByText(
        'Explore is turned off on this instance: this snapshot is shared by its link only.',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('snapshot-card-editor')).toBeNull();
    expect(screen.queryByTestId('thumbnail-upload')).toBeNull();
  });

  it('asks to republish old snapshots for a thumbnail', async () => {
    await renderEditor(view({ hasContent: false }));
    expect(screen.getByText(/publish the project again/)).toBeTruthy();
    expect(screen.queryByTestId('thumbnail-upload')).toBeNull();
  });

  it('marks values prefilled from the project', async () => {
    await renderEditor(
      view({
        card: { ...view().card, period: '1540' },
        defaulted: ['period'],
      }),
    );
    expect(
      screen.getByText(
        'Some fields were filled in from the project. Save the card to keep them.',
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText('Period') as HTMLInputElement).value).toBe(
      '1540',
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'Save the card',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it('tells its parent about edits and listing changes', async () => {
    const ready = view({
      card: { ...view().card, description: 'Saved' },
      hasThumbnail: true,
      termsAcceptedAt: '2026-12-01T00:00:00.000Z',
    });
    const onDirtyChange = vi.fn();
    const onListingChange = vi.fn();
    vi.mocked(getSnapshotCard).mockResolvedValue(ready);
    const { unmount } = renderWithProviders(
      <SnapshotCardEditor
        snapshotId={ready.id}
        onDirtyChange={onDirtyChange}
        onListingChange={onListingChange}
      />,
    );
    await screen.findByTestId('snapshot-card-editor');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    const description = screen.getByLabelText('Description');
    fireEvent.change(description, { target: { value: 'Edited' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.change(description, { target: { value: 'Saved' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    // A refused listing changes nothing.
    vi.mocked(setSnapshotListing).mockRejectedValueOnce(
      new ExploreApiError(400, 'needs', { missing: ['thumbnail'] }),
    );
    fireEvent.click(listButton());
    await screen.findByText(/it needs: a thumbnail/);
    expect(onListingChange).not.toHaveBeenCalled();

    vi.mocked(setSnapshotListing).mockResolvedValue({ ...ready, listed: true });
    fireEvent.click(listButton());
    await waitFor(() => expect(onListingChange).toHaveBeenCalledTimes(1));

    fireEvent.change(description, { target: { value: 'Edited' } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});
