import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { SideDrawer } from './SideDrawer.tsx';
import { updateProject } from '../../features/projects/api/Project/updateProject.ts';
import { getUserAllProjects } from '../../features/projects/api/Project/getUserAllProjects.ts';
import toast from 'react-hot-toast';
import { handleLock } from '../../features/projects/api/Project/handleLock.ts';
import type { User } from '../../features/auth/types/types.ts';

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
  handleLock: vi.fn().mockResolvedValue(undefined),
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
  getUserManifests: vi.fn().mockResolvedValue([]),
}));
vi.mock(
  '../../features/projects/api/snapshot/generateProjectSnapShot.ts',
  () => ({
    generateSnapshot: vi.fn(),
  }),
);
vi.mock('../../utils/customHooks/useAdminSettings.ts', () => ({
  useAdminSettings: () => ({ data: undefined, isPending: false }),
}));
vi.mock('./RightSideBar/AppSideBar.tsx', () => ({ AppSideBar: () => null }));
// The drawer only shows the status it is given.
vi.mock('./SideDrawer/MMUDrawer', () => ({
  MMUDrawer: ({ saveStatus }: { saveStatus: string }) => (
    <div data-testid="status">{saveStatus}</div>
  ),
}));

const workspace = { windows: { w1: {} }, viewers: {}, manifests: {} };
// A Redux-like Mirador store.
let state: Record<string, unknown> = workspace;
const listeners = new Set<() => void>();
const store = {
  getState: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  set: (patch: Record<string, unknown>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  },
};

// Stands for the project page: mounts the viewer handle, and lets the test
// change the project the way the rest of the app does.
vi.mock('./SideDrawer/Content', () => ({
  Content: ({
    miradorViewerRef,
    HandleSetUserProjects,
    userProjects,
  }: {
    miradorViewerRef: { current: unknown };
    HandleSetUserProjects: (projects: unknown[]) => void;
    userProjects: { title: string }[];
  }) => {
    useEffect(() => {
      miradorViewerRef.current = {
        setViewer: () => store.getState(),
        saveProject: () => {},
      };
    }, [miradorViewerRef]);
    return (
      <>
        <span data-testid="title">{userProjects[0]?.title}</span>
        <button
          onClick={() =>
            HandleSetUserProjects([
              { ...userProjects[0], title: 'Renamed project' },
            ])
          }
        >
          rename
        </button>
      </>
    );
  },
}));

const user = { id: 7, name: 'Ann' } as User;
const project = { id: 1, title: 'First title', rights: 'ADMIN' };

const renderDrawer = () =>
  render(
    <MemoryRouter initialEntries={['/app/projects/1']}>
      <SideDrawer
        user={user}
        handleDisconnect={vi.fn()}
        selectedProjectId={1}
        setSelectedProjectId={vi.fn()}
        setViewer={vi.fn()}
        viewer={{ store }}
      />
    </MemoryRouter>,
  );

describe('SideDrawer autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    state = workspace;
    vi.mocked(getUserAllProjects).mockResolvedValue([project]);
    vi.mocked(updateProject).mockReset();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const autosave = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });

  it('saves the latest project, quietly, without changing it in place', async () => {
    vi.mocked(updateProject).mockImplementation(async ({ project }) => project);
    renderDrawer();
    expect(await screen.findByTestId('title')).toHaveTextContent('First title');

    act(() => screen.getByText('rename').click());
    expect(screen.getByTestId('title')).toHaveTextContent('Renamed project');

    await autosave();

    expect(updateProject).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(updateProject).mock.calls[0][0].project;
    expect(saved).toMatchObject({
      id: 1,
      title: 'Renamed project',
      userWorkspace: workspace,
    });
    expect(saved).not.toHaveProperty('rights');
    expect(project).not.toHaveProperty('userWorkspace');
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByTestId('status')).toHaveTextContent('saved');
  });

  it('reports a failed save once, and keeps the error status', async () => {
    vi.mocked(updateProject).mockResolvedValue(undefined);
    renderDrawer();
    await screen.findByTestId('title');

    await autosave();
    await autosave();

    expect(updateProject).toHaveBeenCalledTimes(2);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('status')).toHaveTextContent('error');
  });

  it('asks before leaving the page only while changes are unsaved', async () => {
    vi.mocked(updateProject).mockImplementation(async ({ project }) => project);
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    renderDrawer();
    await screen.findByTestId('title');
    expect(leave()).toBe(false);

    await act(async () => {
      store.set({ viewers: { w1: { zoom: 2 } } });
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId('status')).toHaveTextContent('dirty');
    expect(leave()).toBe(true);

    await autosave();
    expect(screen.getByTestId('status')).toHaveTextContent('saved');
    expect(leave()).toBe(false);
  });

  it('neither saves nor prompts for a reader, and says the project is read only', async () => {
    vi.mocked(getUserAllProjects).mockResolvedValue([
      { ...project, rights: 'reader' },
    ]);
    vi.mocked(handleLock).mockClear();
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    renderDrawer();
    await screen.findByTestId('title');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('status')).toHaveTextContent('readOnly');

    await act(async () => {
      store.set({ viewers: { w1: { zoom: 2 } } });
      await vi.advanceTimersByTimeAsync(300);
    });
    await autosave();

    expect(updateProject).not.toHaveBeenCalled();
    expect(handleLock).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByTestId('status')).toHaveTextContent('readOnly');
    expect(leave()).toBe(false);
  });
});
