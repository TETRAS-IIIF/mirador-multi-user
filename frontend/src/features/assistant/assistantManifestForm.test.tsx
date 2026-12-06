import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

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
    stopRun: vi.fn(async () => ({})),
    addNote: vi.fn(async () => ({})),
    answerConfirm: vi.fn(async () => ({})),
    getModels: vi.fn(async () => null),
    listRuns: vi.fn(async () => []),
    getMyUsage: vi.fn(async () => null),
  };
});
vi.mock('./components/AnswerFeedback.tsx', () => ({
  AnswerFeedback: () => null,
}));
vi.mock('../projects/api/Project/getUserAllProjects.ts', () => ({
  getUserAllProjects: vi.fn(async () => [{ id: 12, title: 'Mapas' }]),
}));
vi.mock('../metadata/api/getMetadataFormat.ts', () => ({
  getMetadataFormat: vi.fn(async () => [{ title: 'Dublin Core' }]),
}));

import * as api from './api.ts';
import type { AssistantEvent } from './api.ts';
import { AssistantPanel } from './components/AssistantPanel.tsx';
import {
  getManifestForm,
  registerManifestPage,
  setManifestForm,
  type ManifestForm,
} from './manifestFormBridge.ts';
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

/** The dock outside a project, with the Manifests page's form, if any. */
function renderDock(form: Partial<ManifestForm> | null, extra = {}) {
  setManifestForm(
    form
      ? ({
          page: 'manifest-create',
          onProposal: vi.fn(),
          ...form,
        } as ManifestForm)
      : null,
  );
  return render(
    <AssistantPanel
      viewer={undefined}
      page="manifests"
      language="en"
      onClose={vi.fn()}
      {...extra}
    />,
  );
}

const send = (text: string) => {
  fireEvent.change(
    screen.getByRole('textbox', { name: /assistant.placeholder/ }),
    { target: { value: text } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));
};

describe('the dock with the Manifests page form', () => {
  beforeEach(() => {
    vi.mocked(api.streamChat).mockReset();
    vi.mocked(api.answerConfirm).mockClear();
    setManifestForm(null);
  });

  it('works on the creation form: context, intro, and fills the form on request', async () => {
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r1', conversationId: 1, model: 'm' });
      onEvent(diff);
      onEvent({ type: 'done', stopReason: 'end_turn' });
    });
    const onProposal = vi.fn();
    renderDock({ page: 'manifest-create', onProposal });
    expect(api.getCurrentConversation).toHaveBeenCalled();
    expect(screen.getByTestId('assistant-title')).toHaveTextContent(
      'assistant.contextManifestCreate',
    );
    expect(screen.getByText('assistant.manifestCreateIntro')).toBeTruthy();
    send('Build the Tlotzin manifest');

    await screen.findByTestId('manifest-diff');
    const [body] = vi.mocked(api.streamChat).mock.calls[0];
    expect(body.context).toEqual({ page: 'manifest-create', language: 'en' });
    expect(screen.getByTestId('manifest-diff-canvases')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'assistant.fillForm' }));
    expect(onProposal).toHaveBeenCalledWith(diff);
    await waitFor(() =>
      expect(screen.getByText('assistant.applied')).toBeTruthy(),
    );
  });

  it('works on the edit form: sends the manifest being edited', async () => {
    vi.mocked(api.streamChat).mockResolvedValue(undefined);
    renderDock({ page: 'manifest-edit', mmuManifestId: 7, title: 'Codex' });
    expect(screen.getByText('assistant.manifestEditIntro')).toBeTruthy();
    expect(screen.getByTestId('assistant-title')).toHaveTextContent(
      'assistant.contextManifestEdit',
    );
    send('Improve the description');
    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    expect(vi.mocked(api.streamChat).mock.calls[0][0].context).toEqual({
      page: 'manifest-edit',
      mmuManifestId: 7,
      language: 'en',
    });
  });

  it('shows a handed-over proposal as already in the form, once', () => {
    renderDock({ page: 'manifest-create', initialProposal: diff });
    expect(screen.getByText('assistant.applied')).toBeTruthy();
    expect(getManifestForm()?.initialProposal).toBeNull();
  });

  it('without a form, "Review and create" opens the creation form on the Manifests page', async () => {
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r2', conversationId: 1, model: 'm' });
      onEvent(diff);
      onEvent({ type: 'done', stopReason: 'end_turn' });
    });
    const openCreation = vi.fn();
    const unregister = registerManifestPage({ openCreation });
    renderDock(null);
    send('Build it');
    fireEvent.click(
      await screen.findByRole('button', { name: 'assistant.reviewAndCreate' }),
    );
    expect(openCreation).toHaveBeenCalledWith(diff);
    unregister();
  });

  it('asks before saving, with each change, and reports the save to the form', async () => {
    const changes = [
      { field: 'title', before: 'Codex', after: 'Codex Xolotl' },
      { field: 'metadata.identifier', before: 'en', after: null },
    ];
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r9', conversationId: 1, model: 'm' });
      onEvent({
        type: 'confirm',
        callId: 'c1',
        message: 'Save 2 change(s) to the manifest "Codex"?',
        estimate: { drafts: 0, costUsd: 0 },
        changes,
      });
      // The answer waits for the user, then the save is reported.
      await new Promise((resolve) => setTimeout(resolve, 50));
      onEvent({ type: 'manifest_saved', mmuManifestId: 12, changes });
    });
    const onSaved = vi.fn();
    renderDock({ page: 'manifest-edit', mmuManifestId: 12, onSaved });
    send('Save it');

    const confirm = await screen.findByTestId('assistant-confirm');
    expect(confirm.textContent).toContain('Codex Xolotl');
    expect(confirm.textContent).toContain('assistant.removedValue');
    expect(confirm.textContent).not.toContain('assistant.estimate');
    fireEvent.click(
      screen.getByRole('button', { name: 'assistant.saveChanges' }),
    );
    expect(api.answerConfirm).toHaveBeenCalledWith('r9', 'c1', true);
    expect(screen.getByText('assistant.approved')).toBeTruthy();

    await screen.findByText('assistant.savedInMmu');
    expect(onSaved).toHaveBeenCalledWith(12);
  });

  it('declines a save', async () => {
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r10', conversationId: 1, model: 'm' });
      onEvent({
        type: 'confirm',
        callId: 'c2',
        message: 'Save 1 change(s)?',
        estimate: { drafts: 0, costUsd: 0 },
        changes: [{ field: 'title', before: 'A', after: 'B' }],
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    renderDock({ page: 'manifest-create' });
    send('Save it');
    await screen.findByTestId('assistant-confirm');
    fireEvent.click(screen.getByRole('button', { name: 'assistant.no' }));
    expect(api.answerConfirm).toHaveBeenCalledWith('r10', 'c2', false);
    expect(screen.getByText('assistant.declined')).toBeTruthy();
  });

  it('mentions elements while the assistant is answering, in the note sent to it', async () => {
    // The answer keeps running until the test ends.
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r7', conversationId: 1, model: 'm' });
      await new Promise(() => undefined);
    });
    vi.mocked(api.addNote).mockClear();
    setManifestForm(null);
    render(
      <AssistantPanel
        viewer={undefined}
        page="manifests"
        language="en"
        onClose={vi.fn()}
        userId={3}
        manifests={[{ id: 7, title: 'Codex Xolotl' }]}
      />,
    );
    const field = screen.getByRole('textbox', {
      name: 'assistant.placeholder',
    }) as HTMLTextAreaElement;
    const type = (value: string) =>
      fireEvent.change(field, {
        target: { value, selectionStart: value.length },
      });
    type('Look for dates');
    fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));
    await waitFor(() =>
      expect(field).toHaveAttribute('placeholder', 'assistant.addWhileRunning'),
    );

    type('Also compare with @codex');
    fireEvent.click(
      await screen.findByRole('option', { name: /Codex Xolotl/ }),
    );
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(api.addNote).toHaveBeenCalled());
    expect(api.addNote).toHaveBeenCalledWith(
      'r7',
      'Also compare with @[Codex Xolotl](manifest:7)',
    );
  });

  it('mentions manifests, media, projects and formats with @, without a viewer', async () => {
    vi.mocked(api.streamChat).mockResolvedValue(undefined);
    setManifestForm({ page: 'manifest-create', onProposal: vi.fn() });
    vi.mocked(api.getCurrentConversation).mockResolvedValueOnce({
      conversationId: 1,
      title: null,
      messages: [{ role: 'user', text: 'Like @[Codex](manifest:7)' }],
    });
    render(
      <AssistantPanel
        viewer={undefined}
        page="manifests"
        language="en"
        onClose={vi.fn()}
        userId={3}
        manifests={[
          {
            id: 7,
            title: 'Codex Xolotl',
            thumbnailUrl: 'https://e.org/codex.jpg',
          },
        ]}
        medias={[{ id: 5, title: 'tl_01_vis', mediaTypes: 'image' }]}
      />,
    );
    // History shows mentions as chips, with the manifest's thumbnail.
    const chip = await screen.findByTestId('assistant-message-mention');
    expect(chip).toHaveTextContent('Codex');
    expect(
      within(chip).getByTestId('mention-thumbnail').querySelector('img'),
    ).toHaveAttribute('src', 'https://e.org/codex.jpg');
    // No viewer: no region button.
    expect(screen.queryByLabelText('assistant.selectRegion')).toBeNull();

    const field = screen.getByRole('textbox', {
      name: 'assistant.placeholder',
    }) as HTMLTextAreaElement;
    const type = (value: string) =>
      fireEvent.change(field, {
        target: { value, selectionStart: value.length },
      });
    type('Like @codex');
    fireEvent.click(
      await screen.findByRole('option', { name: /Codex Xolotl/ }),
    );
    type(`${field.value}from @tl_01`);
    fireEvent.click(await screen.findByRole('option', { name: /tl_01_vis/ }));
    type(`${field.value}in @mapas`);
    expect(
      await screen.findByRole('option', { name: /Mapas/ }),
    ).toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'assistant.send' }));

    await waitFor(() => expect(api.streamChat).toHaveBeenCalled());
    const [body] = vi.mocked(api.streamChat).mock.calls[0];
    expect(body.message).toBe(
      'Like @[Codex Xolotl](manifest:7) from @[tl_01_vis](media:5) in @mapas',
    );
    expect(body.mentions).toEqual([
      { kind: 'manifest', id: '7', label: 'Codex Xolotl' },
      { kind: 'media', id: '5', label: 'tl_01_vis' },
    ]);
    expect(body.context).toEqual({ page: 'manifest-create', language: 'en' });
  });
});
