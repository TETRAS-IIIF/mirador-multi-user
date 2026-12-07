import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/test-utils.tsx';
import { TopBarSearch } from './TopBarSearch.tsx';
import { registerShortcutHelp } from './helpBridge.ts';
import { searchAnnotations } from '../mirador/api/annotationApi.ts';
import { requestProjectCreation } from '../projects/projectCreationBridge.ts';
import { requestManifestCreation } from '../library/libraryBridge.ts';
import { requestAssistantJob } from '../assistant/jobDialogBridge.ts';
import { isAssistantEnabled } from '../assistant/api.ts';
import type { User } from '../auth/types/types.ts';
import type { Project } from '../projects/types/types.ts';
import type { Manifest } from '../manifest/types/types.ts';
import type { Media } from '../media/types/types.ts';

vi.mock('../mirador/api/annotationApi.ts', () => ({
  searchAnnotations: vi.fn(),
}));
vi.mock('../projects/projectCreationBridge.ts', () => ({
  requestProjectCreation: vi.fn(),
}));
vi.mock('../library/libraryBridge.ts', () => ({
  requestManifestCreation: vi.fn(),
}));
vi.mock('../assistant/jobDialogBridge.ts', () => ({
  requestAssistantJob: vi.fn(),
}));
vi.mock('../assistant/uiBridge.ts', () => ({
  runPageAction: vi.fn().mockResolvedValue(''),
}));
vi.mock('../assistant/manifestFormBridge.ts', () => ({
  openAssistantDock: vi.fn(),
}));
vi.mock('../assistant/api.ts', () => ({
  isAssistantEnabled: vi.fn(() => false),
}));

const user = { id: 7, _isAdmin: false } as User;
const projects = [
  { id: 1, title: 'Harbour drawings' },
  { id: 2, title: 'Codex Mendoza' },
] as Project[];
const manifests = [
  { id: 11, title: 'Harbour map 1820' },
  { id: 12, title: 'Letters' },
] as Manifest[];
const medias = [{ id: 21, title: 'harbour.jpg' }] as Media[];

const setup = (
  props: Partial<{ user: User; projectOpen: boolean; projectId: number }> = {},
) => {
  const goTo = vi.fn();
  renderWithProviders(
    <>
      <input aria-label="other field" />
      <TopBarSearch
        user={props.user ?? user}
        projects={projects}
        manifests={manifests}
        medias={medias}
        projectOpen={props.projectOpen ?? false}
        projectId={props.projectId}
        goTo={goTo}
      />
    </>,
  );
  return { goTo };
};

const searchField = () =>
  screen.getByRole('combobox', {
    name: 'Search projects, manifests, media, annotations, actions…',
  });

const pressCtrlK = (target: Element = document.body) =>
  fireEvent.keyDown(target, { key: 'k', ctrlKey: true });

describe('search everything', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isAssistantEnabled).mockReturnValue(false);
    vi.mocked(searchAnnotations).mockResolvedValue({
      items: [],
      total: 0,
      page: 0,
      pageSize: 5,
    });
  });

  it('shows a labelled field with its shortcut, and opens on click', async () => {
    setup();
    const button = screen.getByRole('button', {
      name: 'Search projects, manifests, media, annotations, actions…',
    });
    expect(button).toHaveTextContent('Ctrl');
    expect(button).toHaveTextContent('K');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(button);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(searchField()).toHaveFocus();
  });

  it('opens with Ctrl+K, but not while typing in another field', async () => {
    setup();
    pressCtrlK(screen.getByLabelText('other field'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    pressCtrlK();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('closes with Escape', async () => {
    setup();
    pressCtrlK();
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('groups what matches the words typed', async () => {
    setup();
    pressCtrlK();
    await userEvent.type(searchField(), 'harbour');

    const projectsGroup = screen.getByRole('group', { name: 'Projects' });
    expect(
      within(projectsGroup).getByRole('option', { name: /Harbour drawings/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Codex Mendoza')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Manifests' })).getByRole(
        'option',
        { name: /Harbour map 1820/ },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Letters')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Media' })).getByRole('option', {
        name: /harbour\.jpg/,
      }),
    ).toBeInTheDocument();
  });

  it('offers to clear a search that finds nothing', async () => {
    setup();
    pressCtrlK();
    await userEvent.type(searchField(), 'zzqx nothing');
    await screen.findByText('Nothing found. Try other words.');
    await userEvent.click(
      screen.getByRole('button', { name: 'Clear the search' }),
    );
    expect(searchField()).toHaveValue('');
    expect(
      screen.queryByText('Nothing found. Try other words.'),
    ).not.toBeInTheDocument();
  });

  it('opens the result chosen with the arrows and Enter', async () => {
    const { goTo } = setup();
    pressCtrlK();
    await userEvent.type(searchField(), 'harbour');
    // First the project, then the manifest.
    expect(
      screen.getByRole('option', { name: /Harbour drawings/ }),
    ).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    expect(
      screen.getByRole('option', { name: /Harbour map 1820/ }),
    ).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Enter}');

    expect(goTo).toHaveBeenCalledWith('/app/manifests/11');
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('opens a project with a click', async () => {
    const { goTo } = setup();
    await userEvent.click(screen.getByTestId('top-bar-search'));
    await userEvent.type(searchField(), 'codex');
    await userEvent.click(
      screen.getByRole('option', { name: /Codex Mendoza/ }),
    );
    expect(goTo).toHaveBeenCalledWith('/app/projects/2');
  });

  it('finds annotations on the server and opens their project on their canvas', async () => {
    vi.mocked(searchAnnotations).mockResolvedValue({
      items: [
        {
          id: 'anno-1',
          rowId: 5,
          projectId: 2,
          annotationPageId: 'page',
          status: 'published',
          origin: 'human',
          batchId: null,
          model: null,
          editedByHuman: false,
          uncertain: false,
          createdById: 7,
          acceptedById: null,
          createdAt: '',
          updatedAt: '',
          content: {
            body: { type: 'TextualBody', value: '<p>A ship at anchor</p>' },
            target: 'https://example.org/canvas/3#xywh=0,0,10,10',
          },
        },
      ],
      total: 1,
      page: 0,
      pageSize: 5,
    });
    const { goTo } = setup();
    pressCtrlK();
    await userEvent.type(searchField(), 'anchor');

    const option = await screen.findByRole('option', {
      name: /A ship at anchor/,
    });
    expect(option).toHaveTextContent('Codex Mendoza');
    expect(searchAnnotations).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'anchor', pageSize: 5 }),
    );
    // Debounced: not one request per letter.
    expect(
      vi.mocked(searchAnnotations).mock.calls.every(([p]) => p.q === 'anchor'),
    ).toBe(true);

    await userEvent.click(option);
    expect(goTo).toHaveBeenCalledWith(
      `/app/projects/2?canvas=${encodeURIComponent('https://example.org/canvas/3')}`,
    );
  });

  it('offers the actions, the admin one to admins only', async () => {
    setup();
    pressCtrlK();
    const actions = await screen.findByRole('group', { name: 'Actions' });
    for (const name of [
      'New project',
      'New manifest',
      'Open the review queue',
      'Settings',
    ]) {
      expect(
        within(actions).getByRole('option', { name: new RegExp(name) }),
      ).toBeInTheDocument();
    }
    expect(screen.queryByRole('option', { name: /Admin panel/ })).toBeNull();
    expect(
      screen.queryByRole('option', { name: /assistant/i }),
    ).not.toBeInTheDocument();
  });

  it('shows the admin action to admins', async () => {
    const { goTo } = setup({ user: { ...user, _isAdmin: true } as User });
    pressCtrlK();
    await userEvent.type(searchField(), 'admin');
    await userEvent.keyboard('{Enter}');
    expect(goTo).toHaveBeenCalledWith('/app/admin');
  });

  it('runs the actions', async () => {
    const { goTo } = setup();
    pressCtrlK();
    await userEvent.click(
      await screen.findByRole('option', { name: /New project/ }),
    );
    expect(requestProjectCreation).toHaveBeenCalled();

    pressCtrlK();
    await userEvent.click(
      await screen.findByRole('option', { name: /New manifest/ }),
    );
    expect(requestManifestCreation).toHaveBeenCalled();

    pressCtrlK();
    await userEvent.type(searchField(), 'drafts');
    await userEvent.keyboard('{Enter}');
    // Outside a project: the Annotations page's review queue, by its URL.
    expect(goTo).toHaveBeenCalledWith('/app/annotations?tab=review');

    pressCtrlK();
    await userEvent.type(searchField(), 'settings');
    await userEvent.keyboard('{Enter}');
    expect(goTo).toHaveBeenCalledWith('/app/settings');
  });

  it('offers the assistant actions when the assistant is there, with their shortcut', async () => {
    vi.mocked(isAssistantEnabled).mockReturnValue(true);
    setup({ projectOpen: true });
    pressCtrlK();
    const open = await screen.findByRole('option', {
      name: /Open the assistant/,
    });
    expect(within(open).getByLabelText('Ctrl /')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('option', { name: /Start an assistant job/ }),
    );
    expect(requestAssistantJob).toHaveBeenCalled();
  });

  it("opens the project's review queue by its URL in a project", async () => {
    vi.mocked(isAssistantEnabled).mockReturnValue(true);
    const { goTo } = setup({ projectOpen: true, projectId: 2 });
    pressCtrlK();
    await userEvent.type(searchField(), 'drafts');
    await userEvent.keyboard('{Enter}');
    expect(goTo).toHaveBeenCalledWith('/app/projects/2?review=1');
  });

  it('offers no assistant job outside a project', async () => {
    vi.mocked(isAssistantEnabled).mockReturnValue(true);
    setup({ projectOpen: false });
    pressCtrlK();
    await screen.findByRole('option', { name: /Open the assistant/ });
    expect(
      screen.queryByRole('option', { name: /Start an assistant job/ }),
    ).not.toBeInTheDocument();
  });

  it('offers the shortcut help once it is registered', async () => {
    setup();
    pressCtrlK();
    await screen.findByRole('dialog');
    expect(
      screen.queryByRole('option', { name: /Keyboard shortcuts/ }),
    ).not.toBeInTheDocument();

    const openHelp = vi.fn();
    let unregister = () => {};
    act(() => {
      unregister = registerShortcutHelp(openHelp);
    });
    await userEvent.click(
      await screen.findByRole('option', { name: /Keyboard shortcuts/ }),
    );
    expect(openHelp).toHaveBeenCalled();
    act(() => unregister());
  });
});
