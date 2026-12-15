import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import { renderWithProviders } from '../../test/test-utils';
import { SnapshotFactory } from './SnapshotFactory';
import { generateSnapshot } from '../../features/projects/api/snapshot/generateProjectSnapShot.ts';
import { deleteSnapshot } from '../../features/projects/api/snapshot/deleteSnapshot.ts';
import { updateSnapshot } from '../../features/projects/api/snapshot/updateSnapshot.ts';
import { republishSnapshot } from '../../features/projects/api/snapshot/republishSnapshot.ts';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';
import { HttpError } from '../../utils/errorMessage.ts';
import { toastError } from '../../utils/toastError.tsx';
import { Snapshot } from '../../features/projects/types/types.ts';

vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});
vi.mock('../../utils/toastError.tsx', () => ({ toastError: vi.fn() }));
vi.mock(
  '../../features/projects/api/snapshot/generateProjectSnapShot.ts',
  () => ({ generateSnapshot: vi.fn() }),
);
vi.mock('../../features/projects/api/snapshot/deleteSnapshot.ts', () => ({
  deleteSnapshot: vi.fn(),
}));
vi.mock('../../features/projects/api/snapshot/updateSnapshot.ts', () => ({
  updateSnapshot: vi.fn(),
}));
vi.mock('../../features/projects/api/snapshot/republishSnapshot.ts', () => ({
  republishSnapshot: vi.fn(),
}));
vi.mock('../../utils/customHooks/usePublishSettings.ts', () => ({
  usePublishSettings: vi.fn(),
}));
// The Explore card has its own tests.
vi.mock('../../features/explore/components/SnapshotCardEditor.tsx', () => ({
  SnapshotCardEditor: ({
    snapshotId,
    listingLocked,
  }: {
    snapshotId: number;
    listingLocked?: boolean;
  }) => (
    <div data-testid="card-editor">
      {snapshotId}:{String(!!listingLocked)}
    </div>
  ),
}));

const snap = (id: number, extra: Partial<Snapshot> = {}) =>
  ({
    id,
    title: `Snapshot ${id}`,
    hash: `hash${id}`,
    creator: 'Ana',
    created_at: new Date(Date.UTC(2026, 0, id)).toISOString(),
    updated_at: new Date(Date.UTC(2026, 0, id)),
    listed: false,
    moderation: 'ok',
    ...extra,
  }) as Snapshot;

const writeText = vi.fn();

const renderTab = (
  snapshots: Snapshot[],
  { publishAllowed = true, exploreEnabled = true } = {},
) => {
  vi.mocked(usePublishSettings).mockReturnValue({
    publishAllowed,
    exploreEnabled,
    isLoading: false,
  });
  const fetchItems = vi.fn();
  renderWithProviders(
    <SnapshotFactory item={{ id: 7, snapshots }} fetchItems={fetchItems} />,
  );
  return fetchItems;
};

const cards = () => screen.queryAllByTestId('snapshot-card');
const cardTitles = () =>
  cards().map((card) => within(card).getByRole('heading').textContent);
const openMenu = (title: string) =>
  fireEvent.click(
    screen.getByRole('button', { name: `More actions for ${title}` }),
  );

describe('Snapshots tab', () => {
  beforeEach(() => {
    vi.mocked(generateSnapshot).mockReset();
    vi.mocked(deleteSnapshot).mockReset();
    vi.mocked(updateSnapshot).mockReset();
    vi.mocked(republishSnapshot).mockReset();
    vi.mocked(toastError).mockClear();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
  });

  describe('list', () => {
    it('says what a snapshot is when there is none, and publishes one', async () => {
      vi.mocked(generateSnapshot).mockResolvedValue({ id: 1 });
      const fetchItems = renderTab([]);
      expect(screen.getByText('No snapshot yet.')).toBeTruthy();
      expect(
        screen.getAllByRole('button', { name: /publish a snapshot/i }),
      ).toHaveLength(1);

      fireEvent.click(
        screen.getByRole('button', { name: /publish a snapshot/i }),
      );
      await waitFor(() =>
        expect(generateSnapshot).toHaveBeenCalledWith({
          title: 'New snapshot',
          projectId: 7,
        }),
      );
      await waitFor(() => expect(fetchItems).toHaveBeenCalled());
    });

    it('shows one card per snapshot, newest first, with its status', () => {
      renderTab([
        snap(1),
        snap(3, { listed: true }),
        snap(2, { moderation: 'taken_down' }),
        snap(4, { listed: true, moderation: 'unlisted' }),
      ]);
      expect(cardTitles()).toEqual([
        'Snapshot 4',
        'Snapshot 3',
        'Snapshot 2',
        'Snapshot 1',
      ]);
      const status = cards().map(
        (card) => within(card).getByTestId('snapshot-status').textContent,
      );
      expect(status).toEqual([
        'Link only',
        'Listed in Explore',
        'Taken down by an admin',
        'Link only',
      ]);
      // A taken-down link answers 404: nothing to copy or open.
      expect(
        within(cards()[2]).queryByRole('button', { name: /copy link/i }),
      ).toBeNull();
      expect(
        within(cards()[0]).getByRole('button', { name: /copy link/i }),
      ).toBeTruthy();
      expect(
        within(cards()[0])
          .getByRole('link', { name: /open/i })
          .getAttribute('href'),
      ).toMatch(/\/mirador\/hash4\/workspace\.json$/);
    });

    it('shows every snapshot as "Link only" when Explore is off', () => {
      renderTab([snap(1, { listed: true })], { exploreEnabled: false });
      expect(screen.getByTestId('snapshot-status').textContent).toBe(
        'Link only',
      );
    });

    it('copies the link of a card', async () => {
      renderTab([snap(1)]);
      fireEvent.click(screen.getByRole('button', { name: /copy link/i }));
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          expect.stringMatching(/\/mirador\/hash1\/workspace\.json$/),
        ),
      );
      expect(toast.success).toHaveBeenCalled();
    });

    it('shows the filter above 5 snapshots, and pages above 10', () => {
      renderTab([1, 2, 3, 4, 5].map((id) => snap(id)));
      expect(screen.queryByLabelText('Filter snapshots')).toBeNull();
      expect(screen.queryByRole('navigation')).toBeNull();
    });

    it('filters and pages a long list', () => {
      renderTab(Array.from({ length: 11 }, (_, i) => snap(i + 1)));
      expect(cards()).toHaveLength(10);
      expect(cardTitles()[0]).toBe('Snapshot 11');
      fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }));
      expect(cardTitles()).toEqual(['Snapshot 1']);

      fireEvent.change(screen.getByLabelText('Filter snapshots'), {
        target: { value: 'snapshot 1' },
      });
      // Back to page 1: "Snapshot 1", "Snapshot 10", "Snapshot 11".
      expect(cardTitles()).toEqual([
        'Snapshot 11',
        'Snapshot 10',
        'Snapshot 1',
      ]);
      fireEvent.change(screen.getByLabelText('Filter snapshots'), {
        target: { value: 'nothing like it' },
      });
      expect(screen.getByText('No snapshot matches this filter.')).toBeTruthy();
    });
  });

  describe('details', () => {
    it('replaces the list with the link, the embed code and the Explore card', () => {
      renderTab([snap(1), snap(2)]);
      fireEvent.click(
        screen.getByRole('button', { name: 'Details of Snapshot 1' }),
      );
      expect(cards()).toHaveLength(0);
      expect(screen.getByTestId('snapshot-details-title').textContent).toBe(
        'Snapshot 1',
      );
      expect((screen.getByLabelText('Link') as HTMLInputElement).value).toMatch(
        /\/mirador\/hash1\/workspace\.json$/,
      );
      expect(
        (screen.getByLabelText('Embed code') as HTMLTextAreaElement).value,
      ).toMatch(/^<iframe src=".*\/mirador\/hash1\/workspace\.json"/);
      expect(screen.getByTestId('card-editor').textContent).toBe('1:false');
      // The header keeps room for more actions, before Rename.
      expect(
        within(screen.getByTestId('snapshot-details-actions')).getByRole(
          'button',
          { name: /rename/i },
        ),
      ).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /^snapshots$/i }));
      expect(cards()).toHaveLength(2);
    });

    it('copies the embed code', async () => {
      renderTab([snap(1)]);
      fireEvent.click(
        screen.getByRole('button', { name: 'Details of Snapshot 1' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Copy embed code' }));
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          expect.stringMatching(/^<iframe /),
        ),
      );
    });

    it('opens on the embed code from the ⋯ menu', () => {
      renderTab([snap(1)]);
      openMenu('Snapshot 1');
      fireEvent.click(screen.getByRole('menuitem', { name: 'Embed code' }));
      expect(document.activeElement).toBe(screen.getByLabelText('Embed code'));
    });

    it('says in one line that Explore is off', () => {
      renderTab([snap(1)], { exploreEnabled: false });
      fireEvent.click(
        screen.getByRole('button', { name: 'Details of Snapshot 1' }),
      );
      expect(screen.queryByTestId('card-editor')).toBeNull();
      expect(
        screen.getByText(
          'Explore is turned off on this instance: this snapshot is shared by its link only.',
        ),
      ).toBeTruthy();
    });

    it('says a snapshot was taken down, and locks its listing', () => {
      renderTab([snap(1, { moderation: 'taken_down' })]);
      fireEvent.click(
        screen.getByRole('button', { name: 'Details of Snapshot 1' }),
      );
      expect(
        screen.getByText('Taken down by an admin: the link answers 404.'),
      ).toBeTruthy();
      expect(screen.getByTestId('card-editor').textContent).toBe('1:true');
    });

    it('renames from the header, and keeps the dialog open when it fails', async () => {
      vi.mocked(updateSnapshot).mockRejectedValueOnce(new HttpError(403));
      const fetchItems = renderTab([snap(1)]);
      fireEvent.click(
        screen.getByRole('button', { name: 'Details of Snapshot 1' }),
      );
      fireEvent.click(screen.getByRole('button', { name: /rename/i }));
      const dialog = screen.getByRole('dialog', {
        name: 'Rename the snapshot',
      });
      fireEvent.change(within(dialog).getByLabelText('Title'), {
        target: { value: '1st pass' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: /rename/i }));
      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith(
          expect.any(Function),
          expect.objectContaining({
            what: 'The snapshot could not be renamed.',
            inputKept: true,
          }),
        ),
      );
      expect(fetchItems).not.toHaveBeenCalled();
      expect(
        (within(dialog).getByLabelText('Title') as HTMLInputElement).value,
      ).toBe('1st pass');

      vi.mocked(updateSnapshot).mockResolvedValueOnce({});
      fireEvent.click(within(dialog).getByRole('button', { name: /rename/i }));
      await waitFor(() =>
        expect(updateSnapshot).toHaveBeenLastCalledWith({
          title: '1st pass',
          snapshotId: 1,
          projectId: 7,
        }),
      );
      await waitFor(() => expect(fetchItems).toHaveBeenCalled());
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: 'Rename the snapshot' }),
        ).toBeNull(),
      );
    });

    it('deletes after confirmation, then goes back to the list', async () => {
      vi.mocked(deleteSnapshot).mockResolvedValue(undefined);
      const fetchItems = renderTab([snap(1)]);
      fireEvent.click(
        screen.getByRole('button', { name: 'Details of Snapshot 1' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Delete snapshot' }));
      const dialog = screen.getByRole('dialog', {
        name: 'Delete this snapshot?',
      });
      expect(dialog.textContent).toContain('“Snapshot 1”');
      fireEvent.click(
        within(dialog).getByRole('button', { name: /^delete$/i }),
      );
      await waitFor(() =>
        expect(deleteSnapshot).toHaveBeenCalledWith({
          snapshotId: 1,
          projectId: 7,
        }),
      );
      await waitFor(() => expect(fetchItems).toHaveBeenCalled());
      expect(screen.queryByTestId('snapshot-details')).toBeNull();
    });
  });

  describe('delete from the ⋯ menu', () => {
    it('asks first: Cancel keeps the snapshot', async () => {
      renderTab([snap(1)]);
      openMenu('Snapshot 1');
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Delete snapshot' }),
      );
      fireEvent.click(
        within(
          screen.getByRole('dialog', { name: 'Delete this snapshot?' }),
        ).getByRole('button', { name: /cancel/i }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: 'Delete this snapshot?' }),
        ).toBeNull(),
      );
      expect(deleteSnapshot).not.toHaveBeenCalled();
    });

    it('offers Retry when the delete fails', async () => {
      vi.mocked(deleteSnapshot).mockRejectedValue(new HttpError(500));
      renderTab([snap(1)]);
      openMenu('Snapshot 1');
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Delete snapshot' }),
      );
      fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith(
          expect.any(Function),
          expect.objectContaining({
            what: 'The snapshot could not be deleted.',
            retry: expect.any(Function),
          }),
        ),
      );
    });
  });

  describe('publishing off', () => {
    it('keeps only Delete: no creation, no link, no details', async () => {
      vi.mocked(deleteSnapshot).mockResolvedValue(undefined);
      renderTab([snap(1, { listed: true })], { publishAllowed: false });
      expect(
        screen.getByText(/Publishing is disabled on this instance/),
      ).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: /publish a snapshot/i }),
      ).toBeNull();
      expect(screen.queryByRole('button', { name: /copy link/i })).toBeNull();
      expect(screen.queryByRole('link', { name: /open/i })).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Details of Snapshot 1' }),
      ).toBeNull();
      expect(screen.queryByText(/workspace\.json/)).toBeNull();

      openMenu('Snapshot 1');
      expect(
        screen.getAllByRole('menuitem').map((item) => item.textContent),
      ).toEqual(['Delete snapshot']);
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Delete snapshot' }),
      );
      fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
      await waitFor(() =>
        expect(deleteSnapshot).toHaveBeenCalledWith({
          snapshotId: 1,
          projectId: 7,
        }),
      );
    });

    it('shows no Publish button on an empty list', () => {
      renderTab([], { publishAllowed: false });
      expect(screen.getByText('No snapshot yet.')).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: /publish a snapshot/i }),
      ).toBeNull();
    });
  });

  describe('publish errors', () => {
    const publish = () =>
      fireEvent.click(
        screen.getByRole('button', { name: /publish a snapshot/i }),
      );

    it('says why a snapshot was not created, and Retry creates it again', async () => {
      const error = new HttpError(500);
      vi.mocked(generateSnapshot).mockRejectedValue(error);
      renderTab([]);
      publish();
      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith(
          expect.any(Function),
          expect.objectContaining({
            what: 'The snapshot could not be created.',
            error,
          }),
        ),
      );
      const { retry } = vi.mocked(toastError).mock.calls[0][1];
      vi.mocked(generateSnapshot).mockResolvedValue({ id: 1 });
      await retry!();
      expect(generateSnapshot).toHaveBeenCalledTimes(2);
    });

    it('keeps the "open the project first" message for a project without workspace', async () => {
      vi.mocked(generateSnapshot).mockRejectedValue(new HttpError(400));
      renderTab([]);
      publish();
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringMatching(/Unable to create snapshot/),
        ),
      );
      expect(toastError).not.toHaveBeenCalled();
    });

    it('says the snapshot is too large, without a Retry that would fail again', async () => {
      vi.mocked(generateSnapshot).mockRejectedValue(new HttpError(413));
      renderTab([]);
      publish();
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringMatching(/too large/),
        ),
      );
      expect(toastError).not.toHaveBeenCalled();
    });
  });

  describe('update from project', () => {
    const openDetails = () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Details of Snapshot 1' }),
      );
    const updateButton = () =>
      screen.getByRole('button', { name: 'Update from project' });
    const confirm = () =>
      fireEvent.click(
        within(screen.getByTestId('republish-snapshot-dialog')).getByRole(
          'button',
          { name: 'Update' },
        ),
      );

    it('sits in the details header, before Rename', () => {
      renderTab([snap(1)]);
      openDetails();
      const actions = screen.getByTestId('snapshot-details-actions');
      const labels = within(actions)
        .getAllByRole('button')
        .map((b) => b.textContent);
      expect(labels).toEqual(['Update from project', 'Rename']);
      expect((updateButton() as HTMLButtonElement).disabled).toBe(false);
    });

    it('is not offered when publishing is off', () => {
      renderTab([snap(1)], { publishAllowed: false });
      expect(
        screen.queryByRole('button', { name: 'Update from project' }),
      ).toBeNull();
      expect(screen.queryByTestId('snapshot-republish')).toBeNull();
    });

    it('is disabled for a taken-down snapshot, saying why', () => {
      renderTab([snap(1, { moderation: 'taken_down' })]);
      openDetails();
      expect(
        (screen.getByTestId('snapshot-republish') as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      expect(
        screen
          .getByTestId('snapshot-republish-disabled')
          .getAttribute('aria-label'),
      ).toBe("This snapshot was taken down by an admin and can't be updated.");
    });

    it('asks first; Cancel changes nothing', async () => {
      renderTab([snap(1)]);
      openDetails();
      fireEvent.click(updateButton());
      const dialog = screen.getByTestId('republish-snapshot-dialog');
      expect(
        within(dialog).getByText(/The link and embed code stay the same/),
      ).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: /cancel/i }));
      await waitFor(() =>
        expect(screen.queryByTestId('republish-snapshot-dialog')).toBeNull(),
      );
      expect(republishSnapshot).not.toHaveBeenCalled();
    });

    it('updates the snapshot, says so and reloads the list', async () => {
      vi.mocked(republishSnapshot).mockResolvedValue(snap(1));
      const fetchItems = renderTab([snap(1)]);
      openDetails();
      fireEvent.click(updateButton());
      confirm();
      await waitFor(() =>
        expect(republishSnapshot).toHaveBeenCalledWith({
          snapshotId: 1,
          projectId: 7,
        }),
      );
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith(
          'Snapshot updated from the project',
        ),
      );
      expect(fetchItems).toHaveBeenCalled();
      // Still on the details of the same snapshot.
      expect(screen.getByTestId('snapshot-details')).toBeTruthy();
    });

    it.each([
      [400, /Unable to create snapshot/],
      [413, /too large/],
      [409, /taken down by an admin and can't be updated/],
      [403, /don't have the rights on this project, or publishing is disabled/],
    ])('explains a %i without a Retry', async (status, message) => {
      vi.mocked(republishSnapshot).mockRejectedValue(new HttpError(status));
      const fetchItems = renderTab([snap(1)]);
      openDetails();
      fireEvent.click(updateButton());
      confirm();
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringMatching(message),
        ),
      );
      expect(toastError).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
      await waitFor(() => expect(fetchItems).toHaveBeenCalled());
    });

    it('offers Retry for other errors', async () => {
      const error = new HttpError(500);
      vi.mocked(republishSnapshot).mockRejectedValue(error);
      renderTab([snap(1)]);
      openDetails();
      fireEvent.click(updateButton());
      confirm();
      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith(
          expect.any(Function),
          expect.objectContaining({
            what: 'The snapshot could not be updated from the project.',
            error,
          }),
        ),
      );
      const { retry } = vi.mocked(toastError).mock.calls[0][1];
      vi.mocked(republishSnapshot).mockResolvedValue(snap(1));
      await retry!();
      expect(republishSnapshot).toHaveBeenCalledTimes(2);
    });
  });
});
