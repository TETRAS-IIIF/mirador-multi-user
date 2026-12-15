import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'node:fs/promises';
import { Snapshot } from './entities/snapshot.entity';
import { SnapshotContent } from './entities/snapshot-content.entity';
import { SnapshotModeration } from './entities/snapshot-moderation.enum';
import { PublishPolicyService } from '../../publish-policy/publish-policy.service';
import { SNAPSHOT_HASH } from '../../LinkModules/link-group-project/link-group-project.service';
import { uploadDir } from '../../utils/upload-urls';
import { DEFAULT_PROJECT_SNAPSHOT_FILE_NAME } from '../../utils/constants';

/** Longest hash looked up: generateRandomHash gives 40 characters. */
const MAX_HASH_LENGTH = 128;

/** The few columns the public routes need, never the card or the content. */
export type ServableSnapshot = Pick<
  Snapshot,
  'id' | 'hash' | 'updated_at' | 'listed' | 'moderation'
>;

/** The answer of every refusal: nobody learns whether a hash exists. */
export const notFound = () => new NotFoundException('Snapshot not found');

/** Path of the file a snapshot was written to before snapshots moved to the database. */
export const legacySnapshotFile = (hash: string) =>
  `${uploadDir(hash)}/${DEFAULT_PROJECT_SNAPSHOT_FILE_NAME}`;

/**
 * Reads published snapshots for the public routes (no login). Every check
 * that fails ends in the same 404.
 */
@Injectable()
export class SnapshotPublicService {
  constructor(
    @InjectRepository(Snapshot)
    private readonly snapshotRepository: Repository<Snapshot>,
    @InjectRepository(SnapshotContent)
    private readonly contentRepository: Repository<SnapshotContent>,
    private readonly publishPolicy: PublishPolicyService,
  ) {}

  /** The snapshot row behind a hash, without its content, or null. */
  private async findByHash(hash: unknown): Promise<ServableSnapshot | null> {
    if (
      typeof hash !== 'string' ||
      hash.length > MAX_HASH_LENGTH ||
      !SNAPSHOT_HASH.test(hash)
    ) {
      return null;
    }
    return this.snapshotRepository.findOne({
      where: { hash },
      select: {
        id: true,
        hash: true,
        updated_at: true,
        listed: true,
        moderation: true,
      },
    });
  }

  /**
   * The snapshot whose workspace may be served: publishing on, valid hash,
   * row found, not taken down. Throws 404 otherwise.
   */
  async servableSnapshot(hash: unknown): Promise<ServableSnapshot> {
    if (!(await this.publishPolicy.isPublishAllowed())) throw notFound();
    const snapshot = await this.findByHash(hash);
    if (!snapshot || snapshot.moderation === SnapshotModeration.TAKEN_DOWN) {
      throw notFound();
    }
    return snapshot;
  }

  /**
   * The snapshot whose thumbnail may be served: Explore on, listed by its
   * owner, moderation ok. Throws 404 otherwise.
   */
  async listedSnapshot(hash: unknown): Promise<ServableSnapshot> {
    if (!(await this.publishPolicy.isExploreEnabled())) throw notFound();
    const snapshot = await this.findByHash(hash);
    if (
      !snapshot ||
      !snapshot.listed ||
      snapshot.moderation !== SnapshotModeration.OK
    ) {
      throw notFound();
    }
    return snapshot;
  }

  /**
   * The workspace JSON text, as stored (never parsed). A snapshot not yet
   * moved to the database is read from its old `workspace.json` file.
   */
  async workspaceText(snapshot: ServableSnapshot): Promise<string> {
    const content = await this.contentRepository.findOne({
      where: { snapshotId: snapshot.id },
      select: { snapshotId: true, workspace: true },
    });
    if (content) return content.workspace;
    try {
      return await fs.readFile(legacySnapshotFile(snapshot.hash), 'utf8');
    } catch {
      throw notFound();
    }
  }

  /** The WebP thumbnail, or 404 when there is none. */
  async thumbnail(snapshot: ServableSnapshot): Promise<Buffer> {
    const content = await this.contentRepository.findOne({
      where: { snapshotId: snapshot.id },
      select: { snapshotId: true, thumbnail: true },
    });
    if (!content?.thumbnail) throw notFound();
    return content.thumbnail;
  }
}
