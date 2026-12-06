import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<object>('./api.ts');
  return {
    ...actual,
    streamChat: vi.fn(),
    getCurrentConversation: vi.fn(async () => ({
      conversationId: null,
      title: null,
      messages: [],
    })),
    newConversation: vi.fn(async () => ({
      conversationId: 2,
      title: null,
      messages: [],
    })),
    listRuns: vi.fn(async () => []),
    getMyUsage: vi.fn(async () => null),
    getModels: vi.fn(async () => null),
    answerViewer: vi.fn(async () => ({})),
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
import { registerNavigator } from './uiBridge.ts';

describe('AssistantPanel outside a project', () => {
  beforeEach(() => {
    vi.mocked(api.streamChat).mockReset();
    vi.mocked(api.streamChat).mockResolvedValue(undefined);
    vi.mocked(api.getCurrentConversation).mockClear();
  });

  it('uses the conversation outside projects and sends the page, without a project', async () => {
    render(
      <AssistantPanel
        viewer={undefined}
        page="media"
        language="fr"
        onClose={vi.fn()}
      />,
    );
    expect(api.getCurrentConversation).toHaveBeenCalled();
    expect(screen.getByTestId('assistant-title')).toHaveTextContent(
      'assistant.title · assistant.pageName.media',
    );
    expect(screen.getByText('assistant.emptyOutsideProject')).toBeTruthy();
    // No viewer: no region button.
    expect(
      screen.queryByRole('button', { name: 'assistant.selectRegion' }),
    ).toBeNull();

    fireEvent.change(
      screen.getByRole('textbox', { name: /assistant.placeholder/ }),
      { target: { value: 'What is in my latest media?' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    const [body] = vi.mocked(api.streamChat).mock.calls[0];
    expect(body.message).toBe('What is in my latest media?');
    expect(body.context).toEqual({ page: 'media', language: 'fr' });
  });

  it("offers the page's suggestions, and sends one on click", async () => {
    const { rerender } = render(
      <AssistantPanel
        viewer={undefined}
        page="media"
        language="en"
        onClose={vi.fn()}
      />,
    );
    const chips = screen.getByTestId('assistant-suggestions');
    expect(chips).toHaveTextContent('assistant.pageSuggestion.describeMedia');
    expect(chips).toHaveTextContent(
      'assistant.pageSuggestion.manifestFromMedia',
    );

    rerender(
      <AssistantPanel
        viewer={undefined}
        page="groups"
        language="en"
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId('assistant-suggestions')).toHaveTextContent(
      'assistant.pageSuggestion.groupRights',
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'assistant.pageSuggestion.groupRights',
      }),
    );
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    const [body] = vi.mocked(api.streamChat).mock.calls[0];
    expect(body.message).toBe('assistant.pageSuggestion.groupRights');
    expect(body.context).toEqual({ page: 'groups', language: 'en' });
  });

  it('runs page actions in MMU (not in Mirador) and answers the assistant', async () => {
    const goToPage = vi.fn();
    const unregister = registerNavigator({
      goToPage,
      currentPage: () => 'projects',
    });
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r9', conversationId: 1, model: 'm' });
      onEvent({
        type: 'viewer',
        callId: 'v9',
        action: 'navigate',
        args: { page: 'media' },
      });
      onEvent({ type: 'done', stopReason: 'end_turn' });
    });
    render(
      <AssistantPanel
        viewer={undefined}
        page="projects"
        language="en"
        onClose={vi.fn()}
      />,
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: /assistant.placeholder/ }),
      { target: { value: 'take me to my media' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));
    await waitFor(() =>
      expect(api.answerViewer).toHaveBeenCalledWith(
        'r9',
        'v9',
        'Opened the media page.',
      ),
    );
    expect(goToPage).toHaveBeenCalledWith('media');
    unregister();
  });

  it('shows the current background job, with a way to its project', () => {
    const onOpenJobProject = vi.fn();
    const onDismissJob = vi.fn();
    const job = {
      runId: 'r1',
      title: 'Describe plates',
      done: 9,
      total: 9,
      drafts: 41,
      finished: true,
      stopReason: 'end_turn',
    };
    render(
      <AssistantPanel
        viewer={undefined}
        page="media"
        language="en"
        onClose={vi.fn()}
        job={job}
        jobProjectTitle="Codex Xolotl study"
        onOpenJobProject={onOpenJobProject}
        onDismissJob={onDismissJob}
      />,
    );
    const card = screen.getByTestId('assistant-job-card');
    expect(card).toHaveTextContent('assistantJob.finished');
    expect(card).toHaveTextContent('assistantJob.inProject');
    fireEvent.click(
      screen.getByRole('button', { name: 'assistantJob.openProject' }),
    );
    expect(onOpenJobProject).toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'assistantJob.dismiss' }),
    );
    expect(onDismissJob).toHaveBeenCalled();
  });

  it('collapses the dock', () => {
    const onClose = vi.fn();
    render(
      <AssistantPanel
        viewer={undefined}
        page="projects"
        language="en"
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'assistant.collapse' }));
    expect(onClose).toHaveBeenCalled();
  });
});
