import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Snapshot } from './entities/snapshot.entity';
import { SnapshotContent } from './entities/snapshot-content.entity';
import { Repository } from 'typeorm';
import { CreateSnapshotDto } from './dto/create-snapshot.dto';
import { SnapshotModeration } from './entities/snapshot-moderation.enum';

export const SNAPSHOT_TAKEN_DOWN_MESSAGE =
  'This snapshot was taken down by an administrator: it cannot be updated.';

/**
 * 409 for a snapshot an administrator took down: its owner must not bring it
 * back by updating it.
 */
export function assertNotTakenDown(snapshot: Pick<Snapshot, 'moderation'>) {
  if (snapshot.moderation === SnapshotModeration.TAKEN_DOWN) {
    throw new ConflictException(SNAPSHOT_TAKEN_DOWN_MESSAGE);
  }
}

@Injectable()
export class SnapshotService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(Snapshot)
    private readonly snapshotRepository: Repository<Snapshot>,
  ) {}

  async createSnapshot(snapshot: CreateSnapshotDto): Promise<Snapshot> {
    try {
      return await this.snapshotRepository.save({
        ...snapshot,
        project: { id: snapshot.projectId },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating snapshot with error',
        error,
      );
    }
  }

  /**
   * Creates the snapshot row and its content (the workspace JSON text, stored
   * as is) in one transaction: either both exist or neither does.
   */
  async createSnapshotWithContent(
    snapshot: CreateSnapshotDto,
    workspace: string,
  ): Promise<Snapshot> {
    try {
      return await this.snapshotRepository.manager.transaction(
        async (manager) => {
          const saved = await manager.save(Snapshot, {
            ...snapshot,
            project: { id: snapshot.projectId },
          });
          await manager.insert(SnapshotContent, {
            snapshotId: saved.id,
            workspace,
            size: Buffer.byteLength(workspace, 'utf8'),
          });
          return saved as Snapshot;
        },
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating snapshot',
      );
    }
  }

  /**
   * Replaces the content of a published snapshot, in one transaction: the
   * content row is updated (or created, for a snapshot published before
   * snapshots moved to the database), its thumbnail kept, and the snapshot's
   * `updated_at` moved so that ETags and caches change. Everything else on
   * the snapshot row (hash, title, card, listing, moderation) stays.
   * The row is locked first: a take-down that lands meanwhile wins (409).
   */
  async replaceContent(
    snapshotId: number,
    workspace: string,
  ): Promise<Snapshot> {
    try {
      return await this.snapshotRepository.manager.transaction(
        async (manager) => {
          const locked = await manager.findOne(Snapshot, {
            where: { id: snapshotId },
            select: { id: true, moderation: true },
            lock: { mode: 'pessimistic_write' },
          });
          if (!locked) {
            throw new NotFoundException(`Snapshot ${snapshotId} not found`);
          }
          assertNotTakenDown(locked);

          const size = Buffer.byteLength(workspace, 'utf8');
          const hasContent = await manager.exists(SnapshotContent, {
            where: { snapshotId },
          });
          if (hasContent) {
            await manager.update(
              SnapshotContent,
              { snapshotId },
              { workspace, size },
            );
          } else {
            await manager.insert(SnapshotContent, {
              snapshotId,
              workspace,
              size,
            });
          }
          await manager.update(Snapshot, snapshotId, {
            updated_at: () => 'CURRENT_TIMESTAMP(6)',
          });
          return manager.findOne(Snapshot, { where: { id: snapshotId } });
        },
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        'An error occurred while updating snapshot content',
      );
    }
  }

  async findOne(snapshotId: number): Promise<Snapshot> {
    try {
      return await this.snapshotRepository.findOne({
        where: { id: snapshotId },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while finding snapshot with id ${snapshotId} with error`,
        error,
      );
    }
  }

  /** The snapshot, only if it belongs to this project. */
  async findOneInProject(
    snapshotId: number,
    projectId: number,
  ): Promise<Snapshot | null> {
    try {
      return await this.snapshotRepository.findOne({
        where: { id: snapshotId, project: { id: projectId } },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while finding snapshot with id ${snapshotId}`,
        error,
      );
    }
  }

  async updateSnapshot(
    snapshotId: number,
    snapshot: Snapshot,
  ): Promise<Snapshot> {
    try {
      await this.snapshotRepository.update(snapshotId, snapshot);
      return this.findOne(snapshotId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while updating snapshot with id ${snapshotId} with error`,
        error,
      );
    }
  }

  async deleteSnapshot(snapshotId: number): Promise<void> {
    try {
      await this.snapshotRepository.delete(snapshotId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while deleting snapshot with id ${snapshotId} with error`,
        error,
      );
    }
  }

  async findAllProjectSnapshot(projectId: number): Promise<Snapshot[]> {
    try {
      return await this.snapshotRepository.find({
        where: { project: { id: projectId } },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while finding all project snapshot with projectid ${projectId} with error`,
        error,
      );
    }
  }
}
