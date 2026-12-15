import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SnapshotService } from './snapshot.service';
import { Snapshot } from './entities/snapshot.entity';
import {
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { SnapshotContent } from './entities/snapshot-content.entity';
import { SnapshotModeration } from './entities/snapshot-moderation.enum';

describe('SnapshotService', () => {
  let service: SnapshotService;
  let repo: jest.Mocked<Repository<Snapshot>>;
  let manager: Record<string, jest.Mock>;

  beforeEach(async () => {
    const repoMock: Partial<jest.Mocked<Repository<Snapshot>>> = {
      save: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      find: jest.fn(),
    };
    manager = {
      findOne: jest.fn(),
      exists: jest.fn(),
      update: jest.fn(),
      insert: jest.fn(),
    };
    (repoMock as any).manager = {
      transaction: jest.fn(async (work) => work(manager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SnapshotService,
        {
          provide: getRepositoryToken(Snapshot),
          useValue: repoMock,
        },
      ],
    }).compile();

    service = module.get(SnapshotService);
    repo = module.get(getRepositoryToken(Snapshot));
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('createSnapshot() passes projectId as nested project object', async () => {
    const dto = {
      title: 'snap',
      description: 'desc',
      projectId: 10,
    } as any;

    const saved = { id: 1, ...dto } as Snapshot;
    repo.save.mockResolvedValue(saved);

    const result = await service.createSnapshot(dto);

    expect(repo.save).toHaveBeenCalledWith({
      ...dto,
      project: { id: dto.projectId },
    });
    expect(result).toBe(saved);
  });

  it('createSnapshot() wraps errors in InternalServerErrorException', async () => {
    repo.save.mockRejectedValue(new Error('db error'));

    await expect(
      service.createSnapshot({ projectId: 1 } as any),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('findOne() delegates to repository', async () => {
    const snap = { id: 5 } as Snapshot;
    repo.findOne.mockResolvedValue(snap);

    const result = await service.findOne(5);

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 5 } });
    expect(result).toBe(snap);
  });

  it('updateSnapshot() calls update then findOne', async () => {
    repo.update.mockResolvedValue({} as any);
    const snap = { id: 7 } as Snapshot;
    repo.findOne.mockResolvedValue(snap);

    const result = await service.updateSnapshot(7, snap);

    expect(repo.update).toHaveBeenCalledWith(7, snap);
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(result).toBe(snap);
  });

  it('deleteSnapshot() calls delete', async () => {
    repo.delete.mockResolvedValue({} as any);

    await service.deleteSnapshot(3);

    expect(repo.delete).toHaveBeenCalledWith(3);
  });

  it('findAllProjectSnapshot() filters by project id', async () => {
    const snaps = [{ id: 1 }, { id: 2 }] as Snapshot[];
    repo.find.mockResolvedValue(snaps);

    const result = await service.findAllProjectSnapshot(9);

    expect(repo.find).toHaveBeenCalledWith({
      where: { project: { id: 9 } },
    });
    expect(result).toBe(snaps);
  });

  describe('replaceContent()', () => {
    const text = '{"workspace":{}}';
    const updated = { id: 4, hash: 'abc' } as Snapshot;

    beforeEach(() => {
      manager.findOne
        .mockResolvedValueOnce({ id: 4, moderation: SnapshotModeration.OK })
        .mockResolvedValueOnce(updated);
    });

    it('updates the content row, keeps the thumbnail, moves updated_at', async () => {
      manager.exists.mockResolvedValue(true);
      await expect(service.replaceContent(4, text)).resolves.toBe(updated);
      expect(manager.findOne.mock.calls[0][1].lock).toEqual({
        mode: 'pessimistic_write',
      });
      expect(manager.update).toHaveBeenCalledWith(
        SnapshotContent,
        { snapshotId: 4 },
        { workspace: text, size: Buffer.byteLength(text, 'utf8') },
      );
      expect(manager.insert).not.toHaveBeenCalled();
      const [entity, id, values] = manager.update.mock.calls[1];
      expect(entity).toBe(Snapshot);
      expect(id).toBe(4);
      expect(Object.keys(values)).toEqual(['updated_at']);
      expect(values.updated_at()).toBe('CURRENT_TIMESTAMP(6)');
    });

    it('creates the content row of a snapshot that only had a file', async () => {
      manager.exists.mockResolvedValue(false);
      await service.replaceContent(4, text);
      expect(manager.insert).toHaveBeenCalledWith(SnapshotContent, {
        snapshotId: 4,
        workspace: text,
        size: Buffer.byteLength(text, 'utf8'),
      });
    });

    it('refuses a snapshot taken down meanwhile (409)', async () => {
      manager.findOne.mockReset();
      manager.findOne.mockResolvedValueOnce({
        id: 4,
        moderation: SnapshotModeration.TAKEN_DOWN,
      });
      await expect(service.replaceContent(4, text)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('answers 404 for a snapshot deleted meanwhile', async () => {
      manager.findOne.mockReset();
      manager.findOne.mockResolvedValueOnce(null);
      await expect(service.replaceContent(4, text)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('wraps database errors in a 500', async () => {
      manager.exists.mockRejectedValue(new Error('db down'));
      await expect(service.replaceContent(4, text)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });
  });
});
