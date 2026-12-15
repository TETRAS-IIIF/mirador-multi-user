import { BadRequestException } from '@nestjs/common';
import {
  MODERATION_DEFAULT_PAGE_SIZE,
  parseModerationReportsQuery,
  parseModerationSnapshotsQuery,
} from './moderation.query';

describe('moderation queries', () => {
  it('has defaults', () => {
    expect(parseModerationSnapshotsQuery({})).toEqual({
      page: 1,
      pageSize: MODERATION_DEFAULT_PAGE_SIZE,
      search: '',
      moderation: 'all',
      listed: 'all',
      reported: false,
    });
    expect(parseModerationReportsQuery({})).toEqual({
      page: 1,
      pageSize: MODERATION_DEFAULT_PAGE_SIZE,
      status: 'open',
      snapshotId: undefined,
    });
  });

  it('reads valid values', () => {
    expect(
      parseModerationSnapshotsQuery({
        page: '3',
        pageSize: '10',
        search: '  cats ',
        moderation: 'taken_down',
        listed: 'yes',
        reported: 'true',
      }),
    ).toEqual({
      page: 3,
      pageSize: 10,
      search: 'cats',
      moderation: 'taken_down',
      listed: 'yes',
      reported: true,
    });
    expect(
      parseModerationReportsQuery({ status: 'all', snapshotId: '7' }),
    ).toMatchObject({ status: 'all', snapshotId: 7 });
  });

  it.each([
    [{ page: '0' }],
    [{ page: '-1' }],
    [{ pageSize: '101' }],
    [{ page: ['1', '2'] }],
    [{ moderation: 'deleted' }],
    [{ listed: 'maybe' }],
    [{ reported: '1' }],
    [{ search: 'x'.repeat(256) }],
    [{ search: { $ne: '' } }],
  ])('refuses %j', (raw) => {
    expect(() => parseModerationSnapshotsQuery(raw)).toThrow(
      BadRequestException,
    );
  });

  it.each([[{ status: 'closed' }], [{ snapshotId: '1 OR 1=1' }]])(
    'refuses reports query %j',
    (raw) => {
      expect(() => parseModerationReportsQuery(raw)).toThrow(
        BadRequestException,
      );
    },
  );
});
