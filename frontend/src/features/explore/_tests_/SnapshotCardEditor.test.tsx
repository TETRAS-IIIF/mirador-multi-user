import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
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

const renderEditor = (initial: SnapshotCardView) => {
  vi.mocked(getSnapshotCard).mockResolvedValue(initial);
  renderWithProviders(<SnapshotCardEditor snapshotId={initial.id} />);
};

const listSwitch = () =>
  screen.getByRole('switch', { name: 'Link only' }) as HTMLInputElement;

describe('SnapshotCardEditor', () => {
  beforeEach(() => {
    nextId += 1;
    vi.mocked(updateSnapshotCard).mockReset();
    vi.mocked(setSnapshotListing).mockReset();
    vi.mocked(uploadSnapshotThumbnail).mockReset();
    vi.mocked(setSnapshotThumbnailFromUrl).mockReset();
  });

  it('needs a description, a thumbnail and the terms box before listing', async () => {
    renderEditor(view());
    await screen.findByText('Explore card');
    expect(listSwitch().disabled).toBe(true);
    const needs = screen.getByTestId('listing-requirements');
    expect(needs.textContent).toContain('a description (saved)');
    expect(needs.textContent).toContain('a thumbnail');
    expect(needs.textContent).toContain('the box above ticked');

    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'A codex' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'I have the right to publish this content',
      }),
    );
    expect(screen.getByTestId('listing-requirements').textContent).toBe(
      'To list this snapshot in Explore, it needs:a thumbnail',
    );
    expect(listSwitch().disabled).toBe(true);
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
    renderEditor(ready);
    await screen.findByText('Explore card');
    fireEvent.change(screen.getByLabelText('Tags'), {
      target: { value: 'maps, , history ' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'I have the right to publish this content',
      }),
    );
    fireEvent.click(listSwitch());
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
    expect(
      await screen.findByRole('switch', { name: 'Listed in Explore' }),
    ).toBeTruthy();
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
    renderEditor(ready);
    await screen.findByText('Explore card');
    fireEvent.click(listSwitch());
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
    renderEditor(initial);
    await screen.findByText('Explore card');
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

  it('greys out listing when Explore is off, and asks to republish old snapshots for a thumbnail', async () => {
    renderEditor(view({ exploreEnabled: false, hasContent: false }));
    await screen.findByText('Explore card');
    expect(
      screen.getByText(
        'Explore is turned off on this instance: this snapshot is shared by its link only.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByText(/publish the project again/)).toBeTruthy();
    expect(screen.queryByTestId('thumbnail-upload')).toBeNull();
  });

  it('marks values prefilled from the project', async () => {
    renderEditor(
      view({
        card: { ...view().card, period: '1540' },
        defaulted: ['period'],
      }),
    );
    await screen.findByText('Explore card');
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
});
