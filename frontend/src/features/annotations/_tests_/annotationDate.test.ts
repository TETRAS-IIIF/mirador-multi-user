import { describe, expect, it } from 'vitest';
import {
  formatAnnotationDate,
  getAnnotationTimestamp,
} from '../annotationUtils.ts';

describe('getAnnotationTimestamp', () => {
  it('reads the editor creationDate, day first', () => {
    expect(getAnnotationTimestamp({ creationDate: '29/11/2026 14:03' })).toBe(
      new Date(2026, 10, 29, 14, 3).getTime(),
    );
    expect(getAnnotationTimestamp({ creationDate: '29/11/2026, 14:03' })).toBe(
      new Date(2026, 10, 29, 14, 3).getTime(),
    );
  });

  it('falls back to the W3C created date', () => {
    expect(
      getAnnotationTimestamp({ created: '2026-11-25T12:59:20.111Z' }),
    ).toBe(Date.parse('2026-11-25T12:59:20.111Z'));
    expect(
      getAnnotationTimestamp({
        creationDate: 'not a date',
        created: '2026-11-25T12:59:20.111Z',
      }),
    ).toBe(Date.parse('2026-11-25T12:59:20.111Z'));
  });

  it('returns null without a date', () => {
    expect(getAnnotationTimestamp({})).toBeNull();
    expect(getAnnotationTimestamp({ created: 'nope' })).toBeNull();
  });
});

describe('formatAnnotationDate', () => {
  it('shows the editor creationDate as written', () => {
    expect(formatAnnotationDate({ creationDate: '29/11/2026 14:03' })).toBe(
      '29/11/2026 14:03',
    );
  });

  it('formats the W3C created date when there is no creationDate', () => {
    expect(
      formatAnnotationDate({ created: '2026-11-25T12:59:20.111Z' }),
    ).not.toBe('');
  });

  it('is empty without a date', () => {
    expect(formatAnnotationDate({})).toBe('');
  });
});
