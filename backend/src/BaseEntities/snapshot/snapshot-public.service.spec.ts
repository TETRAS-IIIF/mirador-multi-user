import * as fs from 'node:fs/promises';
import { NotFoundException } from '@nestjs/common';
import { SnapshotPublicService } from './snapshot-public.service';
import { SnapshotModeration } from './entities/snapshot-moderation.enum';
import { matchesEtag, snapshotEtag } from './snapshot-public.controller';

jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }));

describe('SnapshotPublicService', () => {
  const HASH = 'a'.repeat(40);
  const row = (over: Record<string, unknown> = {}) => ({
    id: 7,
    hash: HASH,
    updated_at: new Date('2026-01-01T00:00:00Z'),
    listed: true,
    moderation: SnapshotModeration.OK,
    ...over,
  });

  let snapshots: { findOne: jest.Mock };
  let contents: { findOne: jest.Mock };
  let policy: { isPublishAllowed: jest.Mock; isExploreEnabled: jest.Mock };
  let service: SnapshotPublicService;

  beforeEach(() => {
    snapshots = { findOne: jest.fn(async () => row()) };
    contents = { findOne: jest.fn() };
    policy = {
      isPublishAllowed: jest.fn(async () => true),
      isExploreEnabled: jest.fn(async () => true),
    };
    service = new SnapshotPublicService(
      snapshots as any,
      contents as any,
      policy as any,
    );
    jest.mocked(fs.readFile).mockReset();
  });

  describe('servableSnapshot', () => {
    it('returns the row, without content columns', async () => {
      await expect(service.servableSnapshot(HASH)).resolves.toMatchObject({
        id: 7,
      });
      const { select } = snapshots.findOne.mock.calls[0][0];
      expect(Object.keys(select).sort()).toEqual(
        ['hash', 'id', 'listed', 'moderation', 'updated_at'].sort(),
      );
    });

    it('answers 404 when publishing is off, without a query', async () => {
      policy.isPublishAllowed.mockResolvedValue(false);
      await expect(service.servableSnapshot(HASH)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(snapshots.findOne).not.toHaveBeenCalled();
    });

    it.each<[unknown, string]>([
      ['', 'empty'],
      ['../etc', 'path'],
      ["a' OR 1=1", 'quote'],
      ['a'.repeat(129), 'too long'],
      [['a', 'b'], 'array'],
      [undefined, 'missing'],
    ])('answers 404 for a malformed hash %p (%s)', async (hash) => {
      await expect(service.servableSnapshot(hash)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(snapshots.findOne).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown or taken-down snapshot', async () => {
      snapshots.findOne.mockResolvedValueOnce(null);
      await expect(service.servableSnapshot(HASH)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      snapshots.findOne.mockResolvedValueOnce(
        row({ moderation: SnapshotModeration.TAKEN_DOWN }),
      );
      await expect(service.servableSnapshot(HASH)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('serves an unlisted (moderated) snapshot: only Explore hides it', async () => {
      snapshots.findOne.mockResolvedValueOnce(
        row({ moderation: SnapshotModeration.UNLISTED, listed: false }),
      );
      await expect(service.servableSnapshot(HASH)).resolves.toBeTruthy();
    });
  });

  describe('listedSnapshot', () => {
    it('needs Explore on, the owner listing and moderation ok', async () => {
      await expect(service.listedSnapshot(HASH)).resolves.toBeTruthy();

      policy.isExploreEnabled.mockResolvedValueOnce(false);
      await expect(service.listedSnapshot(HASH)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      for (const over of [
        { listed: false },
        { moderation: SnapshotModeration.UNLISTED },
        { moderation: SnapshotModeration.TAKEN_DOWN },
      ]) {
        snapshots.findOne.mockResolvedValueOnce(row(over));
        await expect(service.listedSnapshot(HASH)).rejects.toBeInstanceOf(
          NotFoundException,
        );
      }
    });
  });

  describe('workspaceText', () => {
    it('returns the stored text as is', async () => {
      contents.findOne.mockResolvedValue({ workspace: '{"workspace":{}}' });
      await expect(service.workspaceText(row() as any)).resolves.toBe(
        '{"workspace":{}}',
      );
      expect(fs.readFile).not.toHaveBeenCalled();
    });

    it('falls back to the old file while the snapshot is not moved', async () => {
      contents.findOne.mockResolvedValue(null);
      jest.mocked(fs.readFile).mockResolvedValue('{"old":true}' as any);
      await expect(service.workspaceText(row() as any)).resolves.toBe(
        '{"old":true}',
      );
      expect(String(jest.mocked(fs.readFile).mock.calls[0][0])).toMatch(
        new RegExp(`/${HASH}/workspace\\.json$`),
      );
    });

    it('answers 404 when neither exists', async () => {
      contents.findOne.mockResolvedValue(null);
      jest
        .mocked(fs.readFile)
        .mockRejectedValue(Object.assign(new Error('x'), { code: 'ENOENT' }));
      await expect(service.workspaceText(row() as any)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('thumbnail', () => {
    it('returns the image, or 404 when there is none', async () => {
      const image = Buffer.from('webp');
      contents.findOne.mockResolvedValueOnce({ thumbnail: image });
      await expect(service.thumbnail(row() as any)).resolves.toBe(image);
      contents.findOne.mockResolvedValueOnce({ thumbnail: null });
      await expect(service.thumbnail(row() as any)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      contents.findOne.mockResolvedValueOnce(null);
      await expect(service.thumbnail(row() as any)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});

describe('snapshot ETag', () => {
  const snapshot = {
    id: 3,
    updated_at: new Date('2026-01-01T00:00:00Z'),
  } as any;
  const etag = snapshotEtag(snapshot, 'w');

  it('changes with updated_at and with the kind of response', () => {
    expect(etag).toMatch(/^"w-3-\d+"$/);
    expect(
      snapshotEtag({ ...snapshot, updated_at: new Date('2026-01-02') }, 'w'),
    ).not.toBe(etag);
    expect(snapshotEtag(snapshot, 't')).not.toBe(etag);
  });

  it.each<[unknown, boolean]>([
    [etag, true],
    [`W/${etag}`, true],
    [`"other", ${etag}`, true],
    ['*', true],
    ['"other"', false],
    [undefined, false],
    [[etag], false],
  ])('If-None-Match %p matches: %p', (header, expected) => {
    expect(matchesEtag(header, etag)).toBe(expected);
  });
});
