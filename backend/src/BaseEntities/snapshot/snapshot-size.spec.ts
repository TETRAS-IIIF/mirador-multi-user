import { PayloadTooLargeException } from '@nestjs/common';
import {
  SNAPSHOT_MAX_SIZE_DEFAULT_MB,
  snapshotMaxBytes,
  snapshotTooLarge,
} from './snapshot-size';

describe('snapshot size limit', () => {
  const MB = 1024 * 1024;

  it.each([
    [undefined, SNAPSHOT_MAX_SIZE_DEFAULT_MB * MB],
    ['', SNAPSHOT_MAX_SIZE_DEFAULT_MB * MB],
    ['abc', SNAPSHOT_MAX_SIZE_DEFAULT_MB * MB],
    ['-3', SNAPSHOT_MAX_SIZE_DEFAULT_MB * MB],
    ['0', SNAPSHOT_MAX_SIZE_DEFAULT_MB * MB],
    ['30', 30 * MB],
    ['0.5', MB / 2],
  ])('SNAPSHOT_MAX_SIZE_MB=%p gives %p bytes', (value, expected) => {
    expect(snapshotMaxBytes({ SNAPSHOT_MAX_SIZE_MB: value })).toBe(expected);
  });

  it('stays below the default MariaDB max_allowed_packet (16 MB)', () => {
    expect(snapshotMaxBytes({})).toBeLessThan(16 * MB);
  });

  it('refuses with a 413 that gives both sizes', () => {
    const error = snapshotTooLarge(20 * MB, 15 * MB);
    expect(error).toBeInstanceOf(PayloadTooLargeException);
    expect(error.getStatus()).toBe(413);
    expect(error.message).toContain('20.0 MB');
    expect(error.message).toContain('15.0 MB');
  });
});
