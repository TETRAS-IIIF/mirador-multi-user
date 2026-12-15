import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import { SnapshotFactory } from './SnapshotFactory';
import { deleteSnapshot } from '../../features/projects/api/snapshot/deleteSnapshot.ts';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';
import { Snapshot } from '../../features/projects/types/types.ts';

vi.mock('../../features/projects/api/snapshot/deleteSnapshot.ts', () => ({
  deleteSnapshot: vi.fn(),
}));
vi.mock('../../utils/customHooks/usePublishSettings.ts', () => ({
  usePublishSettings: vi.fn(),
}));
vi.mock('./shareLink.tsx', () => ({
  ShareLink: () => <div data-testid="share-link" />,
}));

const snapshots = [
  {
    id: 3,
    title: 'First snapshot',
    hash: 'abc123',
    creator: 'owner',
    updated_at: new Date('2026-01-02'),
  },
] as unknown as Snapshot[];

const renderFactory = (publishAllowed: boolean) => {
  vi.mocked(usePublishSettings).mockReturnValue({
    publishAllowed,
    exploreEnabled: false,
    isLoading: false,
  });
  const fetchItems = vi.fn();
  renderWithProviders(
    <SnapshotFactory item={{ id: 7, snapshots }} fetchItems={fetchItems} />,
  );
  return fetchItems;
};

describe('SnapshotFactory: publishing switch', () => {
  beforeEach(() => {
    vi.mocked(deleteSnapshot).mockReset();
  });

  it('offers the share links and embed code when publishing is on', () => {
    renderFactory(true);
    expect(screen.getByTestId('share-link')).toBeTruthy();
  });

  it('hides links, embed code and creation when publishing is off, but still deletes', async () => {
    const fetchItems = renderFactory(false);
    expect(screen.queryByTestId('share-link')).toBeNull();
    expect(
      screen.getByText(/Publishing is disabled on this instance/),
    ).toBeTruthy();
    expect(screen.getByText('First snapshot')).toBeTruthy();
    expect(screen.queryByText(/workspace\.json/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'DELETE' }));
    await waitFor(() =>
      expect(deleteSnapshot).toHaveBeenCalledWith({
        snapshotId: 3,
        projectId: 7,
      }),
    );
    await waitFor(() => expect(fetchItems).toHaveBeenCalled());
  });
});
