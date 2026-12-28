import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import dayjs from 'dayjs';
import toast from 'react-hot-toast';
import { renderWithProviders } from '../../test/test-utils';
import { MMUModalEdit } from './MMUModalEdit';
import { ITEM_RIGHTS, OBJECT_TYPES } from '../../utils/mmu_types';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';
import type { ExploreTab } from '../../features/explore/components/ExploreTab.tsx';

vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});
vi.mock('../../utils/auth.tsx', () => ({
  useUser: () => ({ data: { id: 1 } }),
}));
vi.mock('../../features/metadata/api/getMetadataFormat.ts', () => ({
  getMetadataFormat: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../features/metadata/api/gettingMetadataForObject.ts', () => ({
  gettingMetadataForObject: vi.fn().mockResolvedValue([{ metadata: {} }]),
}));
vi.mock('../../features/metadata/api/createMetadataForItem.ts', () => ({
  createMetadataForItem: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../features/manifest/api/fetchManifest.ts', () => ({
  fetchManifest: vi.fn().mockResolvedValue({}),
}));
vi.mock('../../utils/customHooks/usePublishSettings.ts', () => ({
  usePublishSettings: vi.fn(() => ({
    publishAllowed: true,
    exploreEnabled: true,
    isLoading: false,
  })),
}));
// The Explore tab has its own tests.
vi.mock('../../features/explore/components/ExploreTab.tsx', () => ({
  ExploreTab: ({
    snapshots,
    onListingChange,
    onDirtyChange,
    onGoToSnapshots,
  }: ComponentProps<typeof ExploreTab>) => (
    <div data-testid="explore-tab">
      {snapshots.length} snapshots
      <button onClick={onListingChange}>list</button>
      <button onClick={() => onDirtyChange(true)}>type</button>
      <button onClick={onGoToSnapshots}>go</button>
    </div>
  ),
}));

const renderEdit = (
  updateItem: () => Promise<void>,
  objectTypes = OBJECT_TYPES.GROUP,
  deleteItem?: (id: number) => void,
) => {
  const close = vi.fn();
  renderWithProviders(
    <MMUModalEdit
      HandleOpenModalEdit={close}
      description=""
      fetchData={() => Promise.resolve()}
      handleAddAccessListItem={() => undefined}
      handleDeleteAccessListItem={() => undefined}
      handleSelectorChange={() => () => Promise.resolve()}
      item={{ id: 3, title: 'Seminar', created_at: dayjs() }}
      itemLabel="Seminar"
      objectTypes={objectTypes}
      deleteItem={deleteItem}
      ownerId={1}
      rights={ITEM_RIGHTS.ADMIN}
      searchBarLabel=""
      searchInput=""
      setSearchInput={() => undefined}
      updateItem={updateItem}
    />,
  );
  return close;
};

describe('saving the edit dialog', () => {
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
  });

  it('closes once the save succeeded', async () => {
    const updateItem = vi.fn().mockResolvedValue(undefined);
    const close = renderEdit(updateItem);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(updateItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3, title: 'Seminar' }),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('stays open with the edits and reports the error when the save fails', async () => {
    const updateItem = vi.fn().mockRejectedValue(new Error('500'));
    const close = renderEdit(updateItem);
    const title = screen.getByDisplayValue('Seminar');
    fireEvent.change(title, { target: { value: 'Seminar 2027' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Seminar 2027')).toBeTruthy();
    // The save button is usable again, so the user can retry.
    expect(
      (screen.getByRole('button', { name: /save/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});

describe('deleting from the edit dialog', () => {
  it('deletes a media at once: it can be restored with Undo', () => {
    const deleteItem = vi.fn();
    renderEdit(vi.fn(), OBJECT_TYPES.MEDIA, deleteItem);
    fireEvent.click(screen.getByText(/^delete$/i).closest('button')!);
    expect(deleteItem).toHaveBeenCalledWith(3);
    expect(screen.queryByText(/deleteDefinitely/i)).toBeNull();
  });

  it('still asks before deleting anything else for good', () => {
    const deleteItem = vi.fn();
    renderEdit(vi.fn(), OBJECT_TYPES.GROUP, deleteItem);
    fireEvent.click(screen.getByText(/^delete$/i).closest('button')!);
    expect(deleteItem).not.toHaveBeenCalled();
  });
});

describe('the tabs of the edit dialog', () => {
  it('scroll sideways, with scroll buttons, so every tab stays reachable', () => {
    renderEdit(vi.fn(), OBJECT_TYPES.MEDIA);
    const tabs = screen.getByTestId('edit-tabs');
    expect(
      tabs
        .querySelector('.MuiTabs-scroller')!
        .classList.contains('MuiTabs-scrollableX'),
    ).toBe(true);
    // No fixed height that would clip the scroll buttons or the indicator.
    expect(getComputedStyle(tabs).height).not.toBe('50px');
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(1);
  });
});

describe('the Explore tab of the project dialog', () => {
  const renderProject = (
    rights = ITEM_RIGHTS.ADMIN,
    objectTypes = OBJECT_TYPES.PROJECT,
  ) => {
    const fetchItems = vi.fn();
    renderWithProviders(
      <MMUModalEdit
        HandleOpenModalEdit={() => undefined}
        description=""
        fetchData={() => Promise.resolve()}
        fetchItems={fetchItems}
        handleAddAccessListItem={() => undefined}
        handleDeleteAccessListItem={() => undefined}
        handleSelectorChange={() => () => Promise.resolve()}
        item={{ id: 3, title: 'Atlas', created_at: dayjs(), snapshots: [] }}
        itemLabel="Atlas"
        objectTypes={objectTypes}
        ownerId={1}
        rights={rights}
        searchBarLabel=""
        searchInput=""
        setSearchInput={() => undefined}
        updateItem={() => Promise.resolve()}
      />,
    );
    return fetchItems;
  };
  // A tab's name is its tooltip.
  const exploreTab = () => screen.queryByRole('tab', { name: /explore/i });
  const selected = (name: RegExp) =>
    screen.getByRole('tab', { name }).getAttribute('aria-selected');

  it('comes right after Snapshots', () => {
    renderProject(ITEM_RIGHTS.EDITOR);
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs.indexOf('Explore')).toBe(tabs.indexOf('Snapshots') + 1);
  });

  it('is hidden when Explore is off, from readers, and on other objects', () => {
    const settings = { publishAllowed: true, isLoading: false };
    vi.mocked(usePublishSettings).mockReturnValue({
      ...settings,
      exploreEnabled: false,
    });
    renderProject();
    expect(exploreTab()).toBeNull();
    cleanup();

    vi.mocked(usePublishSettings).mockReturnValue({
      ...settings,
      exploreEnabled: true,
    });
    renderProject();
    expect(exploreTab()).toBeTruthy();
    cleanup();
    renderProject(ITEM_RIGHTS.READER);
    expect(exploreTab()).toBeNull();
    cleanup();
    renderProject(ITEM_RIGHTS.ADMIN, OBJECT_TYPES.MANIFEST);
    expect(exploreTab()).toBeNull();
  });

  it('reloads the project after a listing, and leads to Snapshots', () => {
    const fetchItems = renderProject();
    fireEvent.click(exploreTab()!);
    // The card has its own Save button: the dialog's would not save it.
    expect(screen.queryByRole('button', { name: /^save$/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'list' }));
    expect(fetchItems).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(selected(/snapshots/i)).toBe('true');
    expect(screen.getByRole('button', { name: /^save$/i })).toBeTruthy();
  });

  it('asks before leaving a card that is not saved', async () => {
    renderProject();
    fireEvent.click(exploreTab()!);
    fireEvent.click(screen.getByRole('button', { name: 'type' }));
    fireEvent.click(screen.getByRole('tab', { name: /basic information/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(selected(/explore/i)).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: /basic information/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(selected(/basic information/i)).toBe('true'));
  });
});
