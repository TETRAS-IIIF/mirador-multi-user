import { describe, expect, it } from 'vitest';
import {
  type DraftEvent,
  type Item,
  withDraftState,
  withEditedDraft,
  withStep,
  withTextDelta,
} from './chatItems.ts';

const draft = (annotationId: string, text = 'a') =>
  ({
    type: 'draft',
    annotationId,
    canvasId: 'c1',
    annotation: { body: { value: text } },
  }) as unknown as DraftEvent;

describe('chatItems', () => {
  it('appends streamed text to the answer being written', () => {
    let items: Item[] = [{ kind: 'user', text: 'hi' }];
    items = withTextDelta(items, 'Hel');
    items = withTextDelta(items, 'lo');
    expect(items).toEqual([
      { kind: 'user', text: 'hi' },
      { kind: 'assistant', text: 'Hello' },
    ]);
  });

  it('adds a step, then updates it in place', () => {
    let items: Item[] = [];
    items = withStep(items, {
      kind: 'step',
      id: 's',
      label: 'L',
      status: 'running',
    });
    items = withTextDelta(items, 'x');
    items = withStep(items, {
      kind: 'step',
      id: 's',
      label: 'L',
      status: 'done',
    });
    expect(items).toEqual([
      { kind: 'step', id: 's', label: 'L', status: 'done' },
      { kind: 'assistant', text: 'x' },
    ]);
  });

  it('changes only the draft concerned', () => {
    const items: Item[] = [
      { kind: 'draft', draft: draft('a1'), state: 'pending' },
      { kind: 'draft', draft: draft('a2'), state: 'pending' },
    ];
    const decided = withDraftState(items, 'a2', 'accepted');
    expect(decided.map((i) => i.kind === 'draft' && i.state)).toEqual([
      'pending',
      'accepted',
    ]);
    const edited = withEditedDraft(items, draft('a1', 'b'));
    expect(edited[0]).toMatchObject({
      draft: { annotation: { body: { value: 'b' } } },
    });
    expect(edited[1]).toBe(items[1]);
  });
});
