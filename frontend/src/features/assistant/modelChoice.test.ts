import { describe, expect, it } from 'vitest';
import { initialModel } from './modelChoice.ts';

const models = [{ id: 'opus' }, { id: 'sonnet' }, { id: 'haiku' }];

describe('initialModel', () => {
  it("starts with the user's last model from any browser", () => {
    expect(
      initialModel({ default: 'opus', models, lastUsed: 'haiku' }, 'sonnet'),
    ).toBe('haiku');
  });

  it("falls back to this browser's choice, then the default", () => {
    expect(
      initialModel({ default: 'opus', models, lastUsed: null }, 'sonnet'),
    ).toBe('sonnet');
    // An older assistant sends no lastUsed.
    expect(initialModel({ default: 'opus', models }, null)).toBe('opus');
  });

  it('ignores models that are no longer allowed', () => {
    expect(
      initialModel({ default: 'opus', models, lastUsed: 'retired' }, 'gone'),
    ).toBe('opus');
  });
});
