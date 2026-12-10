import { DEFAULT_TRASH_DAYS, trashDays } from './annotation.service';

describe('trashDays (ANNOTATION_TRASH_DAYS)', () => {
  it('defaults to 30 days when unset, empty or invalid', () => {
    expect(DEFAULT_TRASH_DAYS).toBe(30);
    for (const raw of [undefined, '', '  ', 'abc', '-1']) {
      expect(trashDays(raw)).toBe(DEFAULT_TRASH_DAYS);
    }
  });

  it('reads a number of days, 0 included', () => {
    expect(trashDays('7')).toBe(7);
    expect(trashDays(' 90 ')).toBe(90);
    expect(trashDays('0')).toBe(0);
  });
});
