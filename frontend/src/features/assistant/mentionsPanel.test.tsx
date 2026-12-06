import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

vi.stubEnv('VITE_CADDY_URL', 'http://files.test');

vi.mock('mirador', () => ({
  addCompanionWindow: () => ({ type: 'ADD_CW' }),
  hoverAnnotation: () => ({ type: 'HOVER' }),
  receiveAnnotation: () => ({ type: 'RECEIVE' }),
  selectAnnotation: (windowId: string, id: string) => ({
    type: 'SELECT',
    windowId,
    id,
  }),
  setCanvas: (windowId: string, canvasId: string) => ({
    type: 'SET_CANVAS',
    windowId,
    canvasId,
  }),
  OSDReferences: { get: () => undefined },
}));
vi.mock('../mirador/api/gettingAnnotationPage.ts', () => ({
  gettingAnnotationPage: vi.fn(async () => []),
}));
vi.mock('../projects/api/Project/getUserAllProjects.ts', () => ({
  getUserAllProjects: vi.fn(async () => [{ id: 12, title: 'Mapas' }]),
}));
vi.mock('../metadata/api/getMetadataFormat.ts', () => ({
  getMetadataFormat: vi.fn(async () => [{ title: 'Dublin Core' }]),
}));
// The user (3) is in "Seminar 2027" with bob; their personal group is not
// offered, nor are they.
vi.mock('../user-group/api/getAllUserGroups.ts', () => ({
  getAllUserGroups: vi.fn(async () => [
    { id: 10, title: 'me', type: 'personal' },
    { id: 20, title: 'Seminar 2027', type: 'multi-user' },
  ]),
}));
vi.mock('../user-group/api/getAllGroupUsers.ts', () => ({
  GetAllGroupUsers: vi.fn(async () => [
    { rights: 'admin', user: { id: 3, name: 'me', mail: 'me@example.org' } },
    { rights: 'editor', user: { id: 4, name: 'bob', mail: 'bob@example.org' } },
  ]),
}));
vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<object>('./api.ts');
  return {
    ...actual,
    streamChat: vi.fn(async () => undefined),
    getCurrentConversation: vi.fn(async () => ({
      conversationId: null,
      title: null,
      messages: [],
    })),
    listRuns: vi.fn(async () => []),
    getMyUsage: vi.fn(async () => null),
    getModels: vi.fn(async () => null),
  };
});

import * as api from './api.ts';
import { getUserAllProjects } from '../projects/api/Project/getUserAllProjects.ts';
import { GetAllGroupUsers } from '../user-group/api/getAllGroupUsers.ts';
import { AssistantPanel } from './components/AssistantPanel.tsx';
import { mentionToAssistant } from './mentionBridge.ts';
import { getSideBarLayout } from '../../components/elements/RightSideBar/sideBarStore.ts';

const MANIFEST = 'https://example.org/m.json';
const CANVAS = 'https://example.org/canvas/1';
const CANVAS_2 = 'https://example.org/canvas/2';
const CANVAS_3 = 'https://example.org/canvas/3';
const ANNOTATION = 'https://mmu.test/anno/1';

function fakeViewer() {
  const dispatched: Record<string, unknown>[] = [];
  return {
    dispatched,
    store: {
      dispatch: (a: unknown) => dispatched.push(a as Record<string, unknown>),
      getState: () => ({
        windows: { w1: { manifestId: MANIFEST, canvasId: CANVAS } },
        workspace: { windowIds: ['w1'], focusedWindowId: 'w1' },
        manifests: {
          [MANIFEST]: {
            json: {
              id: MANIFEST,
              label: { none: ['Codex Xolotl'] },
              items: [
                {
                  id: CANVAS,
                  label: { none: ['folio 12'] },
                  items: [
                    {
                      items: [
                        {
                          body: {
                            id: 'https://iiif.example.org/f12/full/max/0/default.jpg',
                            service: [
                              {
                                id: 'https://iiif.example.org/f12',
                                type: 'ImageService3',
                              },
                            ],
                          },
                        },
                      ],
                    },
                  ],
                },
                { id: CANVAS_2, label: { none: ['folio 13'] } },
                { id: CANVAS_3, label: { none: ['folio 13 verso'] } },
              ],
            },
          },
        },
        annotations: {
          [CANVAS]: {
            [`${CANVAS}/annotationPage`]: {
              json: {
                items: [
                  {
                    id: ANNOTATION,
                    body: [{ value: '<p>Tenayuca, the place</p>' }],
                    target: CANVAS,
                  },
                ],
              },
            },
          },
        },
      }),
    },
  };
}

/** As the MMU API returns them: uploaded media carry their hash and path. */
const MEDIAS = [
  {
    id: 5,
    title: 'tl_01_vis',
    mediaTypes: 'image',
    hash: 'h5',
    path: 'tl_01_vis.jpg',
  },
];

const field = () =>
  screen.getByLabelText('assistant.placeholder') as HTMLTextAreaElement;

/** Types `value` with the caret at its end. */
const type = (value: string) =>
  fireEvent.change(field(), {
    target: { value, selectionStart: value.length },
  });

const renderPanel = (viewer = fakeViewer()) => {
  render(
    <AssistantPanel
      projectId={7}
      viewer={viewer}
      language="en"
      onClose={() => undefined}
      userId={3}
      medias={MEDIAS}
    />,
  );
  return viewer;
};

describe('@ mentions in the assistant panel', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers matching elements, picks one with the keyboard and sends it', async () => {
    renderPanel();
    type('Describe @folio');
    const list = await screen.findByTestId('assistant-mention-options');
    const options = within(list).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      expect.stringContaining('folio 12'),
      expect.stringContaining('folio 13'),
      expect.stringContaining('folio 13 verso'),
    ]);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(within(list).getAllByRole('option')[1]).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.keyDown(field(), { key: 'Enter' });

    expect(field().value).toBe('Describe @folio 13 ');
    expect(screen.queryByTestId('assistant-mention-options')).toBeNull();
    // Typing on after the mention does not reopen the list, even when
    // another page starts with the same words ("folio 13 verso").
    type('Describe @folio 13 ve');
    expect(screen.queryByTestId('assistant-mention-options')).toBeNull();
    expect(screen.getByTestId('assistant-mentions')).toHaveTextContent(
      'folio 13',
    );
    // Enter now sends: the picker is closed.
    type('Describe @folio 13 and its date');
    fireEvent.keyDown(field(), { key: 'Enter' });

    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    const body = vi.mocked(api.streamChat).mock.calls[0][0];
    expect(body.message).toBe(
      `Describe @[folio 13](canvas:${CANVAS_2}) and its date`,
    );
    expect(body.mentions).toEqual([
      {
        kind: 'canvas',
        id: CANVAS_2,
        manifestId: MANIFEST,
        label: 'folio 13',
      },
    ]);
    // Sent: the chip is gone from the input, and shown in the message.
    expect(screen.queryByTestId('assistant-mentions')).toBeNull();
    expect(screen.getByTestId('assistant-message-mention')).toHaveTextContent(
      'folio 13',
    );
  });

  it('offers annotations of the open page, media, projects and metadata formats', async () => {
    renderPanel();
    type('@tenayuca');
    expect(
      await screen.findByRole('option', { name: /Tenayuca, the place/ }),
    ).toBeInTheDocument();
    type('@tl_01');
    expect(
      await screen.findByRole('option', { name: /tl_01_vis/ }),
    ).toBeInTheDocument();
    type('@mapas');
    expect(
      await screen.findByRole('option', { name: /Mapas/ }),
    ).toBeInTheDocument();
    type('@dublin');
    fireEvent.click(await screen.findByRole('option', { name: /Dublin Core/ }));
    // Projects and formats were read once.
    expect(getUserAllProjects).toHaveBeenCalledTimes(1);
    expect(getUserAllProjects).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByLabelText('assistant.send'));
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    const body = vi.mocked(api.streamChat).mock.calls[0][0];
    expect(body.message).toBe('@[Dublin Core](metadataFormat:Dublin%20Core)');
    expect(body.mentions).toEqual([
      { kind: 'metadataFormat', id: 'Dublin Core', label: 'Dublin Core' },
    ]);
  });

  it('offers the user groups and their members, without emails', async () => {
    renderPanel();
    type('@me');
    await waitFor(() => expect(GetAllGroupUsers).toHaveBeenCalled());
    expect(GetAllGroupUsers).toHaveBeenCalledTimes(1);
    expect(GetAllGroupUsers).toHaveBeenCalledWith(20);
    expect(
      screen.queryByRole('option', { name: /^assistant.mentionKind.user/ }),
    ).toBeNull();
    type('@example.org');
    expect(screen.queryByTestId('assistant-mention-options')).toBeNull();
    type('Share it with @semi');
    // The group, and bob (a member of it).
    expect(
      await screen.findByRole('option', {
        name: /bob.*assistant\.mentionKind\.user · Seminar 2027/,
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('option', {
        name: /Seminar 2027.*assistant\.mentionKind\.group · me, bob/,
      }),
    );
    type(`${field().value}and @bo`);
    fireEvent.click(
      await screen.findByRole('option', { name: /mentionKind\.user/ }),
    );

    fireEvent.click(screen.getByLabelText('assistant.send'));
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    const body = vi.mocked(api.streamChat).mock.calls[0][0];
    expect(body.message).toBe(
      'Share it with @[Seminar 2027](group:20) and @[bob](user:4)',
    );
    expect(body.mentions).toEqual([
      { kind: 'group', id: '20', label: 'Seminar 2027' },
      { kind: 'user', id: '4', label: 'bob' },
    ]);
  });

  it('removing a chip removes its @label; Escape closes the list; no mention, no field', async () => {
    renderPanel();
    type('see @folio');
    fireEvent.click(await screen.findByRole('option', { name: /folio 12/ }));
    expect(field().value).toBe('see @folio 12 ');
    fireEvent.click(screen.getByLabelText('assistant.removeMention'));
    expect(field().value).toBe('see ');
    expect(screen.queryByTestId('assistant-mentions')).toBeNull();

    type('see @folio');
    await screen.findByTestId('assistant-mention-options');
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(screen.queryByTestId('assistant-mention-options')).toBeNull();

    // An address is not a mention.
    type('write to a@b.org');
    expect(screen.queryByTestId('assistant-mention-options')).toBeNull();
    fireEvent.click(screen.getByLabelText('assistant.send'));
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    expect(vi.mocked(api.streamChat).mock.calls[0][0]).not.toHaveProperty(
      'mentions',
    );
  });

  it('shows mentions of past messages as chips; a page chip opens the page', async () => {
    vi.mocked(api.getCurrentConversation).mockResolvedValueOnce({
      conversationId: 1,
      title: null,
      messages: [
        {
          role: 'user',
          text: `Compare @[folio 13](canvas:${CANVAS_2}) with @[Tenayuca](annotation:${ANNOTATION})`,
        },
      ],
    });
    const viewer = renderPanel();
    const chips = await screen.findAllByTestId('assistant-message-mention');
    expect(chips.map((c) => c.textContent)).toEqual(['folio 13', 'Tenayuca']);
    fireEvent.click(chips[0]);
    expect(viewer.dispatched).toContainEqual({
      type: 'SET_CANVAS',
      windowId: 'w1',
      canvasId: CANVAS_2,
    });
    fireEvent.click(chips[1]);
    expect(viewer.dispatched).toContainEqual({
      type: 'SELECT',
      windowId: 'w1',
      id: ANNOTATION,
    });
  });

  it('shows thumbnails in the @ picker, the kind icon when there is none', async () => {
    renderPanel();
    const thumbnailOf = (option: HTMLElement) =>
      within(option)
        .getByTestId('mention-option-thumbnail')
        .querySelector('img')
        ?.getAttribute('src');

    type('@folio 12');
    expect(
      thumbnailOf(await screen.findByRole('option', { name: /folio 12/ })),
    ).toBe('https://iiif.example.org/f12/full/!240,240/0/default.jpg');
    type('@tl_01');
    expect(
      thumbnailOf(await screen.findByRole('option', { name: /tl_01_vis/ })),
    ).toBe('http://files.test/h5/thumbnail.webp');
    // A project has no image: its icon instead.
    type('@mapas');
    const project = await screen.findByRole('option', { name: /Mapas/ });
    expect(thumbnailOf(project)).toBeUndefined();
    expect(
      within(project).getByTestId('FolderIcon'),
    ).toBeInTheDocument();
  });

  it('shows thumbnails in chips, a preview on hover, and opens the media in a new tab', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.mocked(api.getCurrentConversation).mockResolvedValueOnce({
      conversationId: 1,
      title: null,
      messages: [
        {
          role: 'user',
          text: `See @[folio 12](canvas:${CANVAS}) and @[tl_01_vis](media:5)`,
        },
      ],
    });
    renderPanel();
    // Past messages: the panel finds what each chip mentions.
    const history = await screen.findAllByTestId('assistant-message-mention');
    expect(
      history.map((c) =>
        within(c)
          .queryByTestId('mention-thumbnail')
          ?.querySelector('img')
          ?.getAttribute('src'),
      ),
    ).toEqual([
      'https://iiif.example.org/f12/full/!240,240/0/default.jpg',
      'http://files.test/h5/thumbnail.webp',
    ]);
    fireEvent.click(history[0]);
    expect(open).toHaveBeenCalledWith(
      'https://iiif.example.org/f12/full/max/0/default.jpg',
      '_blank',
      'noopener,noreferrer',
    );
    fireEvent.click(history[1]);
    expect(open).toHaveBeenLastCalledWith(
      'http://files.test/h5/tl_01_vis.jpg',
      '_blank',
      'noopener,noreferrer',
    );

    // A chip above the input: thumbnail, and a preview on hover.
    type('@folio 12');
    fireEvent.click(await screen.findByRole('option', { name: /folio 12/ }));
    const chip = within(screen.getByTestId('assistant-mentions')).getByRole(
      'button',
      { name: 'assistant.mentionKind.canvas: folio 12' },
    );
    expect(within(chip).getByTestId('mention-thumbnail')).toBeInTheDocument();
    fireEvent.mouseOver(chip);
    const preview = await screen.findByTestId('mention-preview');
    expect(preview).toHaveTextContent('folio 12');
    expect(preview).toHaveTextContent(
      'assistant.mentionKind.canvas · Codex Xolotl',
    );
    expect(preview).toHaveTextContent('assistant.mentionOpen');
    expect(preview.querySelector('img')).toHaveAttribute(
      'src',
      'https://iiif.example.org/f12/full/!240,240/0/default.jpg',
    );
    // Display fields are never sent.
    fireEvent.click(screen.getByLabelText('assistant.send'));
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    expect(vi.mocked(api.streamChat).mock.calls[0][0].mentions).toEqual([
      { kind: 'canvas', id: CANVAS, manifestId: MANIFEST, label: 'folio 12' },
    ]);
    open.mockRestore();
  });

  it('adds a mention asked from the Library to the field, and sends it as a token', async () => {
    // Asked before the assistant was ever shown: added once it is.
    mentionToAssistant({ kind: 'media', id: '5', label: 'tl_01_vis' });
    renderPanel();
    await waitFor(() => expect(field().value).toBe('@tl_01_vis '));
    expect(getSideBarLayout()).toMatchObject({
      open: true,
      slots: ['assistant', null],
    });

    // While shown: added after what the user typed; twice is once.
    type('Compare');
    act(() =>
      mentionToAssistant({ kind: 'project', id: '12', label: 'Mapas' }),
    );
    expect(field().value).toBe('Compare @Mapas ');
    act(() =>
      mentionToAssistant({ kind: 'project', id: '12', label: 'Mapas' }),
    );
    expect(field().value).toBe('Compare @Mapas ');
    type('Compare @Mapas with @tl_01_vis');
    fireEvent.keyDown(field(), { key: 'Enter' });

    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    const body = vi.mocked(api.streamChat).mock.calls[0][0];
    expect(body.message).toBe(
      'Compare @[Mapas](project:12) with @[tl_01_vis](media:5)',
    );
  });
});
