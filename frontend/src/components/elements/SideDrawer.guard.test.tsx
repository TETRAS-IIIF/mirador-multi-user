import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import {
  createMemoryRouter,
  RouterProvider,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SideDrawer } from './SideDrawer.tsx';
import { NavigationGuardProvider } from './NavigationGuard.tsx';
import { MetadataTable } from '../../features/metadata/components/MetadataTable.tsx';
import { getUserAllProjects } from '../../features/projects/api/Project/getUserAllProjects.ts';
import { getUserManifests } from '../../features/manifest/api/getUserGroupManifests.ts';
import type { User } from '../../features/auth/types/types.ts';
import { MENU_ELEMENT } from '../../utils/utils.ts';
import { ITEM_RIGHTS, OBJECT_TYPES } from '../../utils/mmu_types.ts';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../features/translation/i18n.ts', () => ({
  loadLanguage: vi.fn(),
}));
vi.mock('../../features/projects/api/Project/updateProject.ts', () => ({
  updateProject: vi.fn(),
}));
vi.mock('../../features/projects/api/Project/getUserAllProjects.ts', () => ({
  getUserAllProjects: vi.fn(),
}));
vi.mock('../../features/projects/api/Project/createProject.ts', () => ({
  createProject: vi.fn(),
}));
vi.mock('../../features/projects/api/Project/handleLock.ts', () => ({
  handleLock: vi.fn(),
}));
vi.mock('../../features/projects/api/Project/isProjectLocked.ts', () => ({
  isProjectLocked: vi.fn(),
}));
vi.mock('../../features/auth/api/getUserNameWithId.ts', () => ({
  getUserNameWithId: vi.fn().mockResolvedValue('Bob'),
}));
vi.mock('../../features/projects/api/group/getUserPersonalGroup.ts', () => ({
  getUserPersonalGroup: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../features/user-group/api/getAllUserGroups.ts', () => ({
  getAllUserGroups: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../features/media/api/getUserMedias.ts', () => ({
  getUserMedias: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../features/manifest/api/getUserGroupManifests.ts', () => ({
  getUserManifests: vi.fn(),
}));
vi.mock(
  '../../features/projects/api/snapshot/generateProjectSnapShot.ts',
  () => ({ generateSnapshot: vi.fn() }),
);
// Projects are locked: opening one checks its lock.
vi.mock('../../utils/customHooks/useAdminSettings.ts', () => ({
  useAdminSettings: () => ({
    data: {
      mutableSettings: [{ id: 1, key: 'DISABLE_PROJECT_LOCK', value: 'false' }],
      unMutableSettings: [],
    },
    isPending: false,
  }),
}));
vi.mock('./RightSideBar/AppSideBar.tsx', () => ({ AppSideBar: () => null }));
// The menu: one button per section.
vi.mock('./SideDrawer/MMUDrawer', () => ({
  MMUDrawer: ({
    handleChangeContent,
    selectedContent,
  }: {
    handleChangeContent: (content: string) => void;
    selectedContent: string;
  }) => (
    <nav>
      <span data-testid="menu-selected">{selectedContent}</span>
      {Object.values(MENU_ELEMENT).map((content) => (
        <button key={content} onClick={() => handleChangeContent(content)}>
          menu {content}
        </button>
      ))}
    </nav>
  ),
}));

vi.mock('../../features/metadata/api/getMetadataFormat.ts', () => ({
  getMetadataFormat: vi.fn(async () => [
    { id: 1, title: 'Dublin Core', metadata: [{ term: 'subject' }] },
  ]),
}));
vi.mock('../../features/metadata/api/gettingMetadataForObject.ts', () => ({
  fetchMetadataForObject: vi.fn(async () => []),
}));
vi.mock('../../features/metadata/api/createMetadataForItem.ts', () => ({
  saveMetadataForItem: vi.fn(),
}));

// The page: the metadata table on the Manifests page.
vi.mock('./SideDrawer/Content', () => ({
  Content: ({ selectedContent }: { selectedContent: string }) => (
    <>
      <span data-testid="page">{selectedContent}</span>
      {selectedContent === MENU_ELEMENT.MANIFEST && (
        <MetadataTable
          items={[{ id: 1, title: 'Codex A', rights: ITEM_RIGHTS.ADMIN }]}
          objectType={OBJECT_TYPES.MANIFEST}
          userId={7}
          onClose={vi.fn()}
        />
      )}
    </>
  ),
}));

const user = { id: 7, name: 'Ann' } as User;

/** Holds the open project as `MainContent` does, and shows the URL. */
const App = () => {
  const [projectId, setProjectId] = useState<number>();
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <NavigationGuardProvider>
      <span data-testid="url">{location.pathname}</span>
      <button onClick={() => navigate(-1)}>browser back</button>
      <SideDrawer
        user={user}
        handleDisconnect={vi.fn()}
        selectedProjectId={projectId}
        setSelectedProjectId={setProjectId}
        setViewer={vi.fn()}
        viewer={undefined}
      />
    </NavigationGuardProvider>
  );
};

const renderAt = (entries: string[]) => {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], {
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  render(<RouterProvider router={router} />);
};

const url = () => screen.getByTestId('url').textContent;
const click = (name: string) =>
  act(async () => screen.getByRole('button', { name }).click());
const dialog = () => screen.queryByText('discardChangesTitle');

/** Types a value in the first cell of the table: one unsaved row. */
const editRow = async () => {
  const cell = await screen.findByRole('gridcell', {
    name: 'Codex A, subject',
  });
  await waitFor(() => expect(cell).toHaveAttribute('aria-readonly', 'false'));
  fireEvent.keyDown(cell, { key: 'M' });
  const input = screen.getByRole('textbox', { name: 'Codex A, subject' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(cell).toHaveAttribute('data-unsaved', 'true');
};

describe('leaving the metadata table with unsaved rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getUserAllProjects).mockResolvedValue([]);
    vi.mocked(getUserManifests).mockResolvedValue([]);
  });

  it('asks on a menu click: keep editing stays, discard leaves', async () => {
    renderAt(['/app/manifests']);
    await editRow();

    await click(`menu ${MENU_ELEMENT.PROJECTS}`);
    expect(dialog()).toBeTruthy();
    expect(url()).toBe('/app/manifests');

    await click('keepEditing');
    await waitFor(() => expect(dialog()).toBeNull());
    expect(url()).toBe('/app/manifests');
    expect(
      screen.getByRole('gridcell', { name: 'Codex A, subject' }),
    ).toHaveTextContent('M');

    await click(`menu ${MENU_ELEMENT.PROJECTS}`);
    await click('discardChanges');
    await waitFor(() => expect(url()).toBe('/app/projects'));
    expect(screen.getByTestId('page')).toHaveTextContent(MENU_ELEMENT.PROJECTS);
    expect(screen.queryByTestId('metadata-table')).toBeNull();
  });

  it('asks on browser back', async () => {
    renderAt(['/app/media', '/app/manifests']);
    await editRow();

    await click('browser back');
    expect(dialog()).toBeTruthy();
    expect(url()).toBe('/app/manifests');
    await click('discardChanges');
    await waitFor(() => expect(url()).toBe('/app/media'));
  });

  it('leaves at once without unsaved rows', async () => {
    renderAt(['/app/manifests']);
    await screen.findByRole('gridcell', { name: 'Codex A, subject' });
    await click(`menu ${MENU_ELEMENT.PROJECTS}`);
    expect(url()).toBe('/app/projects');
    expect(dialog()).toBeNull();
  });
});
