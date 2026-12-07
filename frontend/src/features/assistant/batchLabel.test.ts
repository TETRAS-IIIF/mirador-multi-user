import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import i18n from '../translation/i18n';
import { batchLabel, batchName } from './batchLabel.ts';

const t = i18n.getFixedT('en');
const createdAt = '2026-11-29T10:00:00.000Z';
const date = dayjs(createdAt).format('L LT');

describe('batch labels', () => {
  it('shows the title first, then #id and date', () => {
    expect(
      batchLabel(
        { id: 12, kind: 'chat', title: 'Letters of 1789', createdAt },
        t,
      ),
    ).toBe(`Letters of 1789 · #12 · ${date}`);
  });

  it('falls back on what wrote the batch when it has no title', () => {
    expect(batchName({ id: 1, kind: 'chat', title: null }, t)).toBe('Chat');
    expect(batchName({ id: 1, kind: 'job', title: '  ' }, t)).toBe(
      'Background job',
    );
    // Kinds without a label (older batches) show as they are.
    expect(batchName({ id: 1, kind: 'describe' }, t)).toBe('describe');
    expect(batchName({ id: 1 }, t)).toBe('Batch');
  });

  it('adds the extra parts given, skipping empty ones', () => {
    expect(
      batchLabel({ id: 3, kind: 'job', title: null }, t, [
        'claude-opus-5-5',
        undefined,
        'Seven',
      ]),
    ).toBe('Background job · #3 · claude-opus-5-5 · Seven');
  });
});
