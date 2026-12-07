import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

vi.mock('mirador', () => ({
  addCompanionWindow: () => ({ type: 'ADD_CW' }),
  setCanvas: () => ({ type: 'SET_CANVAS' }),
  OSDReferences: { get: () => undefined },
}));
vi.mock('../mirador/api/annotationApi.ts', async () => ({
  ...(await vi.importActual<object>('../mirador/api/annotationApi.ts')),
  countAnnotations: vi.fn(async () => ({ count: 0 })),
}));
vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<object>('./api.ts');
  return {
    ...actual,
    streamChat: vi.fn(),
    getCurrentConversation: vi.fn(),
    newConversation: vi.fn(),
    openConversation: vi.fn(),
    listConversations: vi.fn(),
    renameConversation: vi.fn(),
    deleteConversation: vi.fn(async () => ({ deleted: true })),
    listRuns: vi.fn(async () => []),
    getMyUsage: vi.fn(async () => null),
    getModels: vi.fn(async () => null),
  };
});
vi.mock('./components/AnswerFeedback.tsx', () => ({
  AnswerFeedback: () => null,
}));
vi.mock('../projects/api/Project/getUserAllProjects.ts', () => ({
  getUserAllProjects: vi.fn(async () => []),
}));
vi.mock('../metadata/api/getMetadataFormat.ts', () => ({
  getMetadataFormat: vi.fn(async () => []),
}));

import * as api from './api.ts';
import { AssistantPanel } from './components/AssistantPanel.tsx';
import { setManifestForm } from './manifestFormBridge.ts';

const CANVAS = 'https://example.org/canvas/1';

function fakeViewer() {
  return {
    store: {
      dispatch: vi.fn(),
      getState: () => ({
        windows: {
          w1: { manifestId: 'https://example.org/m.json', canvasId: CANVAS },
        },
        workspace: { windowIds: ['w1'], focusedWindowId: 'w1' },
      }),
    },
  };
}

const send = async (text: string) => {
  fireEvent.change(
    screen.getByRole('textbox', { name: /assistant.placeholder/ }),
    { target: { value: text } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));
  await waitFor(() =>
    expect(vi.mocked(api.streamChat).mock.calls.at(-1)?.[0].message).toBe(text),
  );
  return vi.mocked(api.streamChat).mock.calls.at(-1)![0];
};

const summary = (
  id: number,
  title: string,
  projectTitle: string | null = null,
) => ({
  id,
  title,
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-02T10:00:00Z',
  projectId: projectTitle ? 7 : null,
  projectTitle,
});

describe('one conversation across pages and projects', () => {
  beforeEach(() => {
    vi.mocked(api.streamChat).mockReset();
    // Each answer: the run (in conversation 5), a text, done.
    vi.mocked(api.streamChat).mockImplementation(async (body, onEvent) => {
      onEvent({ type: 'run', runId: 'r1', conversationId: 5, model: 'm' });
      onEvent({ type: 'text', delta: `Answer to ${body.message}` });
      onEvent({ type: 'done', stopReason: 'end_turn' });
    });
    vi.mocked(api.getCurrentConversation).mockReset();
    vi.mocked(api.getCurrentConversation).mockResolvedValue({
      conversationId: 5,
      title: 'Earlier',
      messages: [{ role: 'user', text: 'earlier question' }],
    });
    setManifestForm(null);
  });

  it('keeps the same conversation after entering and leaving a project', async () => {
    const viewer = fakeViewer();
    const panel = (projectId?: number, page: 'media' | 'groups' = 'media') => (
      <AssistantPanel
        projectId={projectId}
        projectTitle={projectId ? 'Codex Xolotl study' : undefined}
        page={page}
        viewer={projectId ? viewer : undefined}
        language="en"
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(panel());
    expect(await screen.findByText('earlier question')).toBeInTheDocument();

    const outside = await send('first, on the Media page');
    expect(outside.conversationId).toBe(5);
    expect(outside.context).toEqual({ page: 'media', language: 'en' });
    expect(
      await screen.findByText('Answer to first, on the Media page'),
    ).toBeInTheDocument();

    // Into a project: the conversation goes on, with the project's context.
    rerender(panel(7));
    expect(screen.getByText('first, on the Media page')).toBeInTheDocument();
    const inside = await send('now in the project');
    expect(inside.conversationId).toBe(5);
    expect(inside.context).toMatchObject({
      projectId: 7,
      canvasId: CANVAS,
      language: 'en',
    });
    expect(inside.context).not.toHaveProperty('page');

    // Out again, on another page: still the same conversation.
    rerender(panel(undefined, 'groups'));
    expect(screen.getByText('earlier question')).toBeInTheDocument();
    expect(screen.getByText('now in the project')).toBeInTheDocument();
    const back = await send('back outside');
    expect(back.conversationId).toBe(5);
    expect(back.context).toEqual({ page: 'groups', language: 'en' });
    // Loaded once, not per page or project.
    expect(api.getCurrentConversation).toHaveBeenCalledTimes(1);
  });

  it('shows the project tools only in a project', async () => {
    const { rerender } = render(
      <AssistantPanel
        projectId={7}
        projectTitle="Codex"
        viewer={fakeViewer()}
        language="en"
        onClose={vi.fn()}
      />,
    );
    const toolbar = screen.getByTestId('assistant-toolbar');
    for (const name of [
      'assistant.selectRegion',
      'assistantJob.open',
      'reviewQueue.open',
    ])
      expect(within(toolbar).getByRole('button', { name })).toBeVisible();
    rerender(
      <AssistantPanel
        page="media"
        viewer={undefined}
        language="en"
        onClose={vi.fn()}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'assistant.selectRegion' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'reviewQueue.open' }),
    ).toBeNull();
    // The page's suggestions come back outside.
    expect(screen.getByTestId('assistant-suggestions')).toHaveTextContent(
      'assistant.pageSuggestion.describeMedia',
    );
  });

  it('opens the review queue on each review request from the strip', async () => {
    const panel = (reviewRequest: number) => (
      <AssistantPanel
        projectId={7}
        projectTitle="Codex"
        viewer={fakeViewer()}
        language="en"
        onClose={vi.fn()}
        reviewRequest={reviewRequest}
      />
    );
    const { rerender } = render(panel(0));
    expect(screen.queryByTestId('review-queue')).toBeNull();
    rerender(panel(1));
    expect(await screen.findByTestId('review-queue')).toBeVisible();
  });

  it('with the address, the review queue follows it', async () => {
    const onReviewChange = vi.fn();
    const panel = (review: { batch?: string } | null) => (
      <AssistantPanel
        projectId={7}
        projectTitle="Codex"
        viewer={fakeViewer()}
        language="en"
        onClose={vi.fn()}
        review={review}
        onReviewChange={onReviewChange}
      />
    );
    const { rerender } = render(panel(null));
    expect(screen.queryByTestId('review-queue')).toBeNull();
    // Its button writes the address; the address opens the queue.
    fireEvent.click(screen.getByRole('button', { name: 'reviewQueue.open' }));
    expect(onReviewChange).toHaveBeenCalledWith({});
    expect(screen.queryByTestId('review-queue')).toBeNull();
    rerender(panel({ batch: '12' }));
    expect(await screen.findByTestId('review-queue')).toBeVisible();
    rerender(panel(null));
    await waitFor(() =>
      expect(screen.queryByTestId('review-queue')).toBeNull(),
    );
  });

  it('opens the review queue when mounted with a pending review request', async () => {
    render(
      <AssistantPanel
        projectId={7}
        projectTitle="Codex"
        viewer={fakeViewer()}
        language="en"
        onClose={vi.fn()}
        reviewRequest={1}
      />,
    );
    expect(await screen.findByTestId('review-queue')).toBeVisible();
  });

  it('"New chat" starts a new conversation; the next message continues it', async () => {
    vi.mocked(api.newConversation).mockResolvedValue({
      conversationId: 9,
      title: null,
      messages: [],
    });
    render(
      <AssistantPanel
        page="media"
        viewer={undefined}
        language="en"
        onClose={vi.fn()}
      />,
    );
    expect(await screen.findByText('earlier question')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'assistant.newChat' }));
    await waitFor(() =>
      expect(screen.queryByText('earlier question')).toBeNull(),
    );
    vi.mocked(api.streamChat).mockResolvedValue(undefined);
    expect((await send('hello')).conversationId).toBe(9);
  });
});

describe('the history menu', () => {
  beforeEach(() => {
    vi.mocked(api.streamChat).mockReset();
    vi.mocked(api.streamChat).mockResolvedValue(undefined);
    vi.mocked(api.getCurrentConversation).mockResolvedValue({
      conversationId: 5,
      title: 'Folio 12 dates',
      messages: [{ role: 'user', text: 'current question' }],
    });
    vi.mocked(api.listConversations).mockResolvedValue({
      conversations: [
        summary(5, 'Folio 12 dates', 'Codex Xolotl study'),
        summary(3, 'New manifest from my photos'),
      ],
      total: 2,
      currentId: 5,
    });
    vi.mocked(api.openConversation).mockResolvedValue({
      conversationId: 3,
      title: 'New manifest from my photos',
      messages: [
        { role: 'user', text: 'Build a manifest' },
        { role: 'assistant', text: 'Here is the grouping.' },
      ],
    });
    setManifestForm(null);
  });

  const openMenu = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'assistant.history' }));
    const menu = await screen.findByTestId('assistant-history');
    await within(menu).findAllByTestId('assistant-history-item');
    return menu;
  };
  const renderPanel = () =>
    render(
      <AssistantPanel
        page="media"
        viewer={undefined}
        language="en"
        onClose={vi.fn()}
      />,
    );

  it('lists past conversations with their date and project, and reopens one', async () => {
    renderPanel();
    expect(await screen.findByText('current question')).toBeInTheDocument();
    const menu = await openMenu();
    const entries = within(menu).getAllByTestId('assistant-history-item');
    expect(entries[0]).toHaveTextContent('Folio 12 dates');
    expect(entries[0]).toHaveTextContent('Codex Xolotl study');
    expect(entries[1]).toHaveTextContent('New manifest from my photos');
    expect(entries[1]).toHaveTextContent('assistant.historyOutsideProjects');
    // The current one is marked.
    expect(
      within(entries[0]).getByRole('button', { name: /Folio 12/ }),
    ).toHaveClass('Mui-selected');

    fireEvent.click(
      within(entries[1]).getByText('New manifest from my photos'),
    );
    await waitFor(() => expect(api.openConversation).toHaveBeenCalledWith(3));
    expect(
      await screen.findByText('Here is the grouping.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('current question')).toBeNull();
    // The next message continues it.
    expect((await send('Add the back cover')).conversationId).toBe(3);
  });

  it('renames a conversation', async () => {
    vi.mocked(api.renameConversation).mockResolvedValue(
      summary(3, 'Photos manifest'),
    );
    renderPanel();
    const menu = await openMenu();
    const second = within(menu).getAllByTestId('assistant-history-item')[1];
    fireEvent.click(
      within(second).getByRole('button', {
        name: 'assistant.renameConversation',
      }),
    );
    const field = within(menu).getByLabelText('assistant.conversationTitle');
    fireEvent.change(field, { target: { value: '  Photos manifest ' } });
    fireEvent.submit(field.closest('form')!);
    await waitFor(() =>
      expect(api.renameConversation).toHaveBeenCalledWith(3, 'Photos manifest'),
    );
    expect(await within(menu).findByText('Photos manifest')).toBeVisible();
  });

  it('deletes a conversation after confirmation; the current one empties the chat', async () => {
    renderPanel();
    expect(await screen.findByText('current question')).toBeInTheDocument();
    const menu = await openMenu();
    const first = within(menu).getAllByTestId('assistant-history-item')[0];
    fireEvent.click(
      within(first).getByRole('button', {
        name: 'assistant.deleteConversation',
      }),
    );
    // Nothing deleted before the user confirms.
    const dialog = await screen.findByRole('dialog', {
      name: 'assistant.deleteConversationTitle',
    });
    expect(api.deleteConversation).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: 'assistant.deleteConversation',
      }),
    );
    await waitFor(() => expect(api.deleteConversation).toHaveBeenCalledWith(5));
    await waitFor(() =>
      expect(screen.queryByText('current question')).toBeNull(),
    );
    // The next message starts a new conversation (none named).
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByTestId('assistant-history')).toBeNull(),
    );
    expect(await send('fresh start')).not.toHaveProperty('conversationId');
  });
});
