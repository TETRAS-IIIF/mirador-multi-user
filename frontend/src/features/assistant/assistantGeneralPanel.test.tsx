import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<object>('./api.ts');
  return {
    ...actual,
    streamChat: vi.fn(),
    getHistory: vi.fn(async () => ({ messages: [] })),
    resetHistory: vi.fn(async () => ({})),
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
import { AssistantGeneralPanel } from './components/AssistantGeneralPanel.tsx';

describe('AssistantGeneralPanel', () => {
  beforeEach(() => {
    vi.mocked(api.streamChat).mockReset();
    vi.mocked(api.streamChat).mockResolvedValue(undefined);
    vi.mocked(api.getHistory).mockClear();
  });

  it('uses the conversation outside projects and sends the page, without a project', async () => {
    render(
      <AssistantGeneralPanel page="media" language="fr" onClose={vi.fn()} />,
    );
    expect(api.getHistory).toHaveBeenCalledWith(api.OUTSIDE_PROJECTS);
    expect(screen.getByTestId('assistant-context')).toHaveTextContent(
      'assistant.contextPage',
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
      <AssistantGeneralPanel page="media" language="en" onClose={vi.fn()} />,
    );
    const chips = screen.getByTestId('assistant-suggestions');
    expect(chips).toHaveTextContent('assistant.pageSuggestion.describeMedia');
    expect(chips).toHaveTextContent(
      'assistant.pageSuggestion.manifestFromMedia',
    );

    rerender(
      <AssistantGeneralPanel page="groups" language="en" onClose={vi.fn()} />,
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

  it('collapses the dock', () => {
    const onClose = vi.fn();
    render(
      <AssistantGeneralPanel page="projects" language="en" onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'assistant.collapse' }));
    expect(onClose).toHaveBeenCalled();
  });
});
