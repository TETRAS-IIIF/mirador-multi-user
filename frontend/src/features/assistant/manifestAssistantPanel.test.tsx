import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<object>('./api.ts');
  return {
    ...actual,
    streamChat: vi.fn(),
    getHistory: vi.fn(async () => ({ messages: [] })),
    resetHistory: vi.fn(async () => ({})),
    stopRun: vi.fn(async () => ({})),
    addNote: vi.fn(async () => ({})),
    getModels: vi.fn(async () => null),
  };
});
vi.mock('./components/AnswerFeedback.tsx', () => ({
  AnswerFeedback: () => null,
}));

import * as api from './api.ts';
import type { AssistantEvent } from './api.ts';
import { ManifestAssistantPanel } from './components/ManifestAssistantPanel.tsx';

const diff: Extract<AssistantEvent, { type: 'manifest_diff' }> = {
  type: 'manifest_diff',
  manifestId: null,
  mmuManifestId: null,
  fields: [{ field: 'label', current: null, suggested: 'Tlotzin map' }],
  canvases: [],
  newCanvases: [
    {
      label: 'f. 1',
      layers: [
        {
          mediaId: 1,
          label: 'Visible',
          url: 'http://files/h1/vis.jpg',
          thumbnailUrl: 'http://files/h1/thumbnail.webp',
          mediaType: 'image',
        },
        {
          mediaId: 2,
          label: 'Infrared',
          url: 'http://files/h2/ir.jpg',
          thumbnailUrl: null,
          mediaType: 'image',
        },
      ],
    },
  ],
  thumbnail: null,
};

describe('ManifestAssistantPanel', () => {
  beforeEach(() => {
    vi.mocked(api.streamChat).mockReset();
  });

  it('chats without a project, and fills the form on request', async () => {
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r1', conversationId: 1, model: 'm' });
      onEvent({
        type: 'step',
        id: 's1',
        label: 'Listing your media',
        status: 'done',
      });
      onEvent(diff);
      onEvent({ type: 'done', stopReason: 'end_turn' });
    });
    const onProposal = vi.fn();
    render(
      <ManifestAssistantPanel
        page="manifest-create"
        language="fr"
        onProposal={onProposal}
        onClose={vi.fn()}
      />,
    );
    expect(api.getHistory).toHaveBeenCalledWith(0);
    fireEvent.change(
      screen.getByRole('textbox', { name: 'assistant.placeholder' }),
      { target: { value: 'Build the Tlotzin manifest' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));

    await screen.findByTestId('manifest-diff');
    const [body] = vi.mocked(api.streamChat).mock.calls[0];
    expect(body.context).toEqual({ page: 'manifest-create', language: 'fr' });
    expect(screen.getByText('✓ Listing your media')).toBeTruthy();
    expect(screen.getByTestId('manifest-diff-canvases')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'assistant.fillForm' }));
    expect(onProposal).toHaveBeenCalledWith(diff);
    await waitFor(() =>
      expect(screen.getByText('assistant.applied')).toBeTruthy(),
    );
  });

  it('sends the manifest being edited', async () => {
    vi.mocked(api.streamChat).mockResolvedValue(undefined);
    render(
      <ManifestAssistantPanel
        page="manifest-edit"
        mmuManifestId={7}
        language="en"
        onProposal={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('assistant.manifestEditIntro')).toBeTruthy();
    fireEvent.change(
      screen.getByRole('textbox', { name: 'assistant.placeholder' }),
      { target: { value: 'Improve the description' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    expect(vi.mocked(api.streamChat).mock.calls[0][0].context).toEqual({
      page: 'manifest-edit',
      mmuManifestId: 7,
      language: 'en',
    });
  });

  it('shows a handed-over proposal as already in the form', () => {
    render(
      <ManifestAssistantPanel
        page="manifest-create"
        language="en"
        initialProposal={diff}
        onProposal={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('assistant.applied')).toBeTruthy();
  });
});
