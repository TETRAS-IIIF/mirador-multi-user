import { describe, expect, it } from 'vitest';
import { embedCode, newestFirst, snapshotStatus } from './snapshotUtils.ts';
import { Snapshot } from '../../types/types.ts';

describe('snapshotStatus', () => {
  it('puts a take-down first, whatever the listing', () => {
    expect(
      snapshotStatus({ listed: true, moderation: 'taken_down' }, true),
    ).toBe('takenDown');
    expect(
      snapshotStatus({ listed: false, moderation: 'taken_down' }, false),
    ).toBe('takenDown');
  });

  it('is listed only when listed, not unlisted by an admin, and Explore is on', () => {
    expect(snapshotStatus({ listed: true, moderation: 'ok' }, true)).toBe(
      'listed',
    );
    expect(snapshotStatus({ listed: true }, true)).toBe('listed');
    expect(snapshotStatus({ listed: true, moderation: 'ok' }, false)).toBe(
      'linkOnly',
    );
    expect(snapshotStatus({ listed: true, moderation: 'unlisted' }, true)).toBe(
      'linkOnly',
    );
    expect(snapshotStatus({ listed: false }, true)).toBe('linkOnly');
  });
});

describe('newestFirst', () => {
  it('orders by creation date, then by id, without changing its input', () => {
    const input = [
      { id: 1, created_at: '2026-01-02T00:00:00Z' },
      { id: 2, created_at: '2026-01-01T00:00:00Z' },
      { id: 3, created_at: '2026-01-02T00:00:00Z' },
      { id: 4, updated_at: new Date('2026-03-01T00:00:00Z') },
    ] as Snapshot[];
    expect(newestFirst(input).map((s) => s.id)).toEqual([4, 3, 1, 2]);
    expect(input.map((s) => s.id)).toEqual([1, 2, 3, 4]);
  });
});

describe('embedCode', () => {
  it('embeds the link in an iframe', () => {
    expect(embedCode('https://example.org/mirador/abc/workspace.json')).toBe(
      '<iframe src="https://example.org/mirador/abc/workspace.json" width="100%" height="600px" style="border:none;" title="Project Snapshot"></iframe>',
    );
  });
});
