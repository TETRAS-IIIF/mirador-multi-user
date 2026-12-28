import { useState, type ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { ExploreTab } from '../components/ExploreTab';
import type { SnapshotCardEditor } from '../components/SnapshotCardEditor.tsx';
import { Snapshot } from '../../projects/types/types.ts';

// The card has its own tests.
vi.mock('../components/SnapshotCardEditor.tsx', () => ({
  SnapshotCardEditor: ({
    snapshotId,
    listingLocked,
    onListingChange,
    onDirtyChange,
  }: ComponentProps<typeof SnapshotCardEditor>) => (
    <div>
      <span data-testid="card-editor">
        {snapshotId}:{String(!!listingLocked)}
      </span>
      <button onClick={onListingChange}>list</button>
      <button onClick={() => onDirtyChange?.(true)}>type</button>
    </div>
  ),
}));

const snap = (id: number, extra: Partial<Snapshot> = {}) =>
  ({
    id,
    title: `Snapshot ${id}`,
    hash: `hash${id}`,
    creator: 'Ana',
    created_at: new Date(Date.UTC(2026, 0, id, 12)).toISOString(),
    updated_at: new Date(Date.UTC(2026, 0, id, 12)),
    listed: false,
    moderation: 'ok',
    ...extra,
  }) as Snapshot;

const props = {
  onListingChange: vi.fn(),
  onDirtyChange: vi.fn(),
  onGoToSnapshots: vi.fn(),
};
const renderTab = (snapshots: Snapshot[]) =>
  renderWithProviders(<ExploreTab snapshots={snapshots} {...props} />);

const picker = () =>
  screen.getByRole('combobox', { name: 'Snapshot' }) as HTMLInputElement;
const editor = () => screen.getByTestId('card-editor').textContent;
const openPicker = () => {
  fireEvent.mouseDown(picker());
  return screen.getAllByRole('option');
};

describe('Explore tab', () => {
  beforeEach(() => {
    Object.values(props).forEach((mock) => mock.mockClear());
  });

  it('leads to the Snapshots tab when there is nothing to list', () => {
    renderTab([]);
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Snapshots' }));
    expect(props.onGoToSnapshots).toHaveBeenCalledTimes(1);
  });

  it('starts on the snapshot listed in Explore', () => {
    renderTab([snap(1), snap(2, { listed: true }), snap(3)]);
    expect(picker().value).toBe('Snapshot 2');
    expect(editor()).toBe('2:false');
  });

  it('starts on the newest one that can be listed otherwise', () => {
    renderTab([snap(1), snap(2), snap(3, { moderation: 'taken_down' })]);
    expect(editor()).toBe('2:false');
  });

  it('offers every snapshot, newest first, with its date and status', () => {
    renderTab([
      snap(1, { listed: true }),
      snap(2),
      snap(3, { moderation: 'taken_down' }),
    ]);
    const options = openPicker();
    expect(
      options.map((o) => within(o).getByTestId('snapshot-status').textContent),
    ).toEqual(['Taken down by an admin', 'Link only', 'Listed in Explore']);
    expect(options[1].textContent).toMatch(
      /Snapshot 2January 2, 2026 .* · Ana/,
    );
  });

  it('shows the card of the chosen snapshot', () => {
    renderTab([snap(1), snap(2, { title: 'Snapshot 1' })]);
    expect(editor()).toBe('2:false');
    // Same title: told apart by the date.
    fireEvent.click(openPicker()[1]);
    expect(editor()).toBe('1:false');
    expect(screen.getByText(/^January 1, 2026 .* · Ana$/)).toBeTruthy();
  });

  it('keeps the choice when the listing changes', () => {
    const Project = () => {
      const [snapshots, setSnapshots] = useState([
        snap(1),
        snap(2, { listed: true }),
      ]);
      return (
        <ExploreTab
          {...props}
          snapshots={snapshots}
          onListingChange={() =>
            setSnapshots([snap(1), snap(2, { listed: false }), snap(3)])
          }
        />
      );
    };
    renderWithProviders(<Project />);
    fireEvent.click(openPicker()[1]);
    fireEvent.click(screen.getByRole('button', { name: 'list' }));
    expect(openPicker()).toHaveLength(3);
    expect(editor()).toBe('1:false');
  });

  it('locks a snapshot taken down by an admin, and says why', () => {
    renderTab([snap(1, { moderation: 'taken_down' })]);
    expect(editor()).toBe('1:true');
    expect(
      screen.getByText('Taken down by an admin: the link answers 404.'),
    ).toBeTruthy();
  });

  it('asks before switching away from a card that is not saved', async () => {
    renderTab([snap(1), snap(2)]);
    fireEvent.click(screen.getByRole('button', { name: 'type' }));
    expect(props.onDirtyChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(openPicker()[1]);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(editor()).toBe('2:false');
    expect(picker().value).toBe('Snapshot 2');

    fireEvent.click(openPicker()[1]);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(editor()).toBe('1:false'));
  });
});
