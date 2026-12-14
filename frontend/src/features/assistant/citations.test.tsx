import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('mirador', () => ({
  addCompanionWindow: () => ({ type: 'ADD_CW' }),
  hoverAnnotation: () => ({ type: 'HOVER' }),
  receiveAnnotation: () => ({ type: 'RECEIVE' }),
  setCanvas: () => ({ type: 'SET_CANVAS' }),
  OSDReferences: { get: () => undefined },
}));
vi.mock('../mirador/api/gettingAnnotationPage.ts', () => ({
  gettingAnnotationPage: vi.fn(async () => []),
}));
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
    getMyUsage: vi.fn(async () => null),
    getModels: vi.fn(async () => null),
  };
});
vi.mock('./components/AnswerFeedback.tsx', () => ({
  AnswerFeedback: () => <div data-testid="answer-feedback" />,
}));

import * as api from './api.ts';
import { type Item, withCitations } from './chatItems.ts';
import { AssistantPanel } from './components/AssistantPanel.tsx';

describe('withCitations', () => {
  const run: Item = { kind: 'run', model: 'm' };

  it('puts the links right under the answer of the current run', () => {
    const items: Item[] = [
      { kind: 'user', text: 'q' },
      run,
      { kind: 'assistant', text: 'Paris' },
      { kind: 'step', id: 's', label: 'Reading example.org', status: 'done' },
    ];
    const next = withCitations(items, [
      { url: 'https://www.wikidata.org/wiki/Q90', title: 'Paris - Wikidata' },
      { url: 'https://example.org/p', title: null },
      { url: 'https://example.org/p', title: 'again' },
      { url: 'javascript:alert(1)', title: 'bad' },
      { title: 'no url' },
      null,
    ]);
    expect(next[3]).toEqual({
      kind: 'citations',
      citations: [
        { url: 'https://www.wikidata.org/wiki/Q90', title: 'Paris - Wikidata' },
        { url: 'https://example.org/p', title: null },
      ],
    });
    expect(next).toHaveLength(5);
  });

  it("doesn't attach to an earlier run's answer, and ignores empty lists", () => {
    const items: Item[] = [run, { kind: 'assistant', text: 'old' }, run];
    const next = withCitations(items, [{ url: 'https://a.org' }]);
    expect(next.at(-1)?.kind).toBe('citations');
    expect(withCitations(items, [])).toBe(items);
    expect(withCitations(items, 'nope')).toBe(items);
    expect(withCitations(items, [{ url: 'ftp://a.org' }])).toBe(items);
  });
});

describe('assistant panel', () => {
  it('shows the cited pages under the answer and ignores unknown events', async () => {
    vi.mocked(api.streamChat).mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'run', runId: 'r1', conversationId: 1, model: 'm' });
      onEvent({
        type: 'step',
        id: 'w1',
        label: 'Searching the web: bishop of Paris 1250',
        status: 'running',
      });
      onEvent({
        type: 'step',
        id: 'w1',
        label: 'Searching the web: bishop of Paris 1250',
        status: 'done',
      });
      onEvent({ type: 'text', delta: 'It was Renaud de Corbeil.' });
      // An event this frontend doesn't know yet.
      onEvent({ type: 'something_new', value: 1 } as never);
      onEvent({
        type: 'citations',
        citations: [
          { url: 'https://en.wikipedia.org/wiki/Renaud', title: 'Renaud' },
          { url: 'https://www.example.org/list', title: null },
          { url: 'javascript:alert(1)', title: 'Evil' },
        ],
      });
      onEvent({ type: 'done', stopReason: 'end_turn' });
    });
    render(
      <AssistantPanel
        projectId={7}
        viewer={{
          store: {
            dispatch: vi.fn(),
            getState: () => ({
              windows: { w1: { manifestId: 'm', canvasId: 'c' } },
              workspace: { windowIds: ['w1'], focusedWindowId: 'w1' },
            }),
          },
        }}
        language="en"
        onClose={() => undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText('assistant.placeholder'), {
      target: { value: 'who?' },
    });
    fireEvent.click(screen.getByLabelText('assistant.send'));
    const box = await screen.findByTestId('assistant-citations');
    expect(within(box).getByText('assistant.citationsTitle')).toBeTruthy();
    const links = within(box).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Renaud', 'example.org']);
    expect(links[0].getAttribute('href')).toBe(
      'https://en.wikipedia.org/wiki/Renaud',
    );
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(screen.queryByText('Evil')).toBeNull();
    expect(
      screen.getByText(/Searching the web: bishop of Paris 1250/),
    ).toBeTruthy();
    // Under the answer, before the feedback.
    const answer = screen.getByText('It was Renaud de Corbeil.');
    const feedback = await screen.findByTestId('answer-feedback');
    expect(
      answer.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      box.compareDocumentPosition(feedback) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
