import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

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
import { setManifestForm, type ManifestForm } from './manifestFormBridge.ts';
// The English strings: the title is checked as the user reads it.
import { renderWithProviders } from '../../test/test-utils.tsx';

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

describe('the header title', () => {
  beforeEach(() => {
    vi.mocked(api.getCurrentConversation).mockResolvedValue({
      conversationId: null,
      title: null,
      messages: [],
    });
    setManifestForm(null);
  });

  const title = () => screen.getByTestId('assistant-title').textContent;

  it('names the project, the page or the manifest form', () => {
    const { rerender, unmount } = renderWithProviders(
      <AssistantPanel
        projectId={7}
        projectTitle="Codex Xolotl study"
        viewer={fakeViewer()}
        language="en"
        onClose={vi.fn()}
      />,
    );
    expect(title()).toBe('Assistant · Codex Xolotl study');
    rerender(
      <AssistantPanel
        page="media"
        viewer={undefined}
        language="en"
        onClose={vi.fn()}
      />,
    );
    expect(title()).toBe('Assistant · Medias');
    unmount();

    setManifestForm({
      page: 'manifest-create',
      onProposal: vi.fn(),
    } as ManifestForm);
    const creating = renderWithProviders(
      <AssistantPanel
        page="manifests"
        viewer={undefined}
        language="en"
        onClose={vi.fn()}
      />,
    );
    expect(title()).toBe('Assistant · Creating a manifest');
    creating.unmount();

    setManifestForm({
      page: 'manifest-edit',
      title: 'Codex',
      mmuManifestId: 4,
      onProposal: vi.fn(),
    } as ManifestForm);
    renderWithProviders(
      <AssistantPanel
        page="manifests"
        viewer={undefined}
        language="en"
        onClose={vi.fn()}
      />,
    );
    expect(title()).toBe('Assistant · Editing “Codex”');
  });
});
