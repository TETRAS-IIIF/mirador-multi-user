import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SideDrawer } from './SideDrawer.tsx';
import { getUserAllProjects } from '../../features/projects/api/Project/getUserAllProjects.ts';
import { updateProject } from '../../features/projects/api/Project/updateProject.ts';
import { handleLock } from '../../features/projects/api/Project/handleLock.ts';
import { isProjectLocked } from '../../features/projects/api/Project/isProjectLocked.ts';
import { getUserManifests } from '../../features/manifest/api/getUserGroupManifests.ts';
import toast from 'react-hot-toast';
import type { User } from '../../features/auth/types/types.ts';
import { MENU_ELEMENT } from '../../utils/utils.ts';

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

const store = {
  getState: () => ({ windows: {}, viewers: {}, manifests: {} }),
  subscribe: () => () => {},
};

// The page: what it shows, and the list's "open" button for project 1.
vi.mock('./SideDrawer/Content', () => ({
  Content: ({
    selectedContent,
    selectedProjectId,
    setSelectedProjectId,
    miradorViewerRef,
  }: {
    selectedContent: string;
    selectedProjectId?: number;
    setSelectedProjectId: (id: number) => void;
    miradorViewerRef: { current: unknown };
  }) => {
    useEffect(() => {
      miradorViewerRef.current = {
        setViewer: () => store.getState(),
        saveProject: () => {},
      };
    }, [miradorViewerRef]);
    return (
      <>
        <span data-testid="page">
          {selectedProjectId
            ? `workspace ${selectedProjectId}`
            : selectedContent}
        </span>
        <button onClick={() => setSelectedProjectId(1)}>list open 1</button>
      </>
    );
  },
}));

const user = { id: 7, name: 'Ann' } as User;
const projects = [
  { id: 1, title: 'One', rights: 'admin' },
  { id: 2, title: 'Two', rights: 'admin' },
  { id: 3, title: 'Three', rights: 'reader' },
];

/** Holds the open project as `MainContent` does, and shows the URL. */
const App = () => {
  const [projectId, setProjectId] = useState<number>();
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <span data-testid="url">{location.pathname + location.search}</span>
      <button onClick={() => navigate(-1)}>browser back</button>
      <SideDrawer
        user={user}
        handleDisconnect={vi.fn()}
        selectedProjectId={projectId}
        setSelectedProjectId={setProjectId}
        setViewer={vi.fn()}
        viewer={{ store }}
      />
    </>
  );
};

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <App />
    </MemoryRouter>,
  );

const page = () => screen.getByTestId('page');
const url = () => screen.getByTestId('url');
const click = (name: string) =>
  act(async () => screen.getByRole('button', { name }).click());

describe('a URL for every main view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getUserAllProjects).mockResolvedValue(projects);
    vi.mocked(getUserManifests).mockResolvedValue([]);
    vi.mocked(handleLock).mockResolvedValue(undefined);
    vi.mocked(isProjectLocked).mockResolvedValue(false);
    vi.mocked(updateProject).mockImplementation(async ({ project }) => project);
  });

  it.each([
    ['/app/projects', MENU_ELEMENT.PROJECTS],
    ['/app/manifests', MENU_ELEMENT.MANIFEST],
    ['/app/manifests/4', MENU_ELEMENT.MANIFEST],
    ['/app/media', MENU_ELEMENT.MEDIA],
    ['/app/annotations', MENU_ELEMENT.ANNOTATION],
    ['/app/groups', MENU_ELEMENT.GROUPS],
    ['/app/settings', MENU_ELEMENT.SETTING],
  ])('opens %s on its view', (path, content) => {
    renderAt(path);
    expect(page()).toHaveTextContent(content);
    expect(screen.getByTestId('menu-selected')).toHaveTextContent(content);
    expect(url()).toHaveTextContent(path);
  });

  it('sends unknown URLs, and the admin page of a non-admin, home', async () => {
    renderAt('/app/nothing-here');
    await waitFor(() => expect(url()).toHaveTextContent('/app/projects'));
    expect(page()).toHaveTextContent(MENU_ELEMENT.PROJECTS);
  });

  it('keeps the admin page for an admin', () => {
    render(
      <MemoryRouter initialEntries={['/app/admin']}>
        <SideDrawer
          user={{ ...user, _isAdmin: true } as User}
          handleDisconnect={vi.fn()}
          setSelectedProjectId={vi.fn()}
          setViewer={vi.fn()}
          viewer={undefined}
        />
      </MemoryRouter>,
    );
    expect(page()).toHaveTextContent(MENU_ELEMENT.ADMIN);
  });

  it('changes the URL on a menu click, and back returns', async () => {
    renderAt('/app/projects');
    await click(`menu ${MENU_ELEMENT.MEDIA}`);
    expect(url()).toHaveTextContent('/app/media');
    expect(page()).toHaveTextContent(MENU_ELEMENT.MEDIA);

    await click(`menu ${MENU_ELEMENT.GROUPS}`);
    expect(url()).toHaveTextContent('/app/groups');

    await click('browser back');
    expect(url()).toHaveTextContent('/app/media');
    expect(page()).toHaveTextContent(MENU_ELEMENT.MEDIA);
  });

  it('opens a project URL through the lock check', async () => {
    renderAt('/app/projects/2');
    await waitFor(() => expect(page()).toHaveTextContent('workspace 2'));
    expect(isProjectLocked).toHaveBeenCalledWith(2);
    expect(handleLock).toHaveBeenCalledWith({ projectId: 2, lock: true });
    expect(url()).toHaveTextContent('/app/projects/2');
  });

  it('goes back to the list when someone else has the project open', async () => {
    vi.mocked(isProjectLocked).mockResolvedValue(42);
    renderAt('/app/projects/2');
    await waitFor(() => expect(url()).toHaveTextContent(/^\/app\/projects$/));
    expect(toast.error).toHaveBeenCalledWith('errorProjectAlreadyOpenBob');
    expect(page()).toHaveTextContent(MENU_ELEMENT.PROJECTS);
    expect(handleLock).not.toHaveBeenCalled();
  });

  it('tells when the project is not available, and goes back to the list', async () => {
    renderAt('/app/projects/99');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('projectNotAvailable'),
    );
    // The data router navigates asynchronously, after the toast.
    await waitFor(() =>
      expect(url()).toHaveTextContent(/^\/app\/projects$/),
    );
    expect(isProjectLocked).not.toHaveBeenCalled();
  });

  it('asks before reopening a project the user has open elsewhere', async () => {
    vi.mocked(isProjectLocked).mockResolvedValue(-1);
    renderAt('/app/projects/2');
    // The confirm dialog of `ModalProjectAlreadyOpenByUser`.
    const cancel = await screen.findByRole('button', { name: /cancel/i });
    expect(page()).toHaveTextContent(MENU_ELEMENT.PROJECTS);
    await act(async () => cancel.click());
    expect(url()).toHaveTextContent(/^\/app\/projects$/);
    expect(handleLock).not.toHaveBeenCalled();
  });

  it('puts a project opened from the list in the URL', async () => {
    renderAt('/app/projects');
    await click('list open 1');
    await waitFor(() => expect(url()).toHaveTextContent('/app/projects/1'));
    expect(page()).toHaveTextContent('workspace 1');
    // Opened by the list, after its own lock check: not checked again.
    expect(isProjectLocked).not.toHaveBeenCalled();
  });

  it('saves and unlocks the workspace when the URL leaves it', async () => {
    renderAt('/app/projects/2');
    await waitFor(() => expect(page()).toHaveTextContent('workspace 2'));
    vi.mocked(handleLock).mockClear();

    await click(`menu ${MENU_ELEMENT.MEDIA}`);
    await waitFor(() => expect(page()).toHaveTextContent(MENU_ELEMENT.MEDIA));
    expect(url()).toHaveTextContent('/app/media');
    expect(handleLock).toHaveBeenCalledWith({ projectId: 2, lock: false });
    expect(updateProject).toHaveBeenCalledWith({
      project: expect.objectContaining({ id: 2 }),
    });

    // Back reopens it, through the lock check again.
    await click('browser back');
    await waitFor(() => expect(page()).toHaveTextContent('workspace 2'));
    expect(isProjectLocked).toHaveBeenCalledTimes(2);
  });

  it("doesn't save a reader's workspace when the URL leaves it", async () => {
    renderAt('/app/projects/3');
    await waitFor(() => expect(page()).toHaveTextContent('workspace 3'));
    vi.mocked(handleLock).mockClear();
    expect(updateProject).not.toHaveBeenCalled();

    await click(`menu ${MENU_ELEMENT.GROUPS}`);
    await waitFor(() => expect(page()).toHaveTextContent(MENU_ELEMENT.GROUPS));
    expect(updateProject).not.toHaveBeenCalled();
    expect(handleLock).not.toHaveBeenCalled();
  });
});
