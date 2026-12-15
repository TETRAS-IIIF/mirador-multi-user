import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Snapshot } from '../BaseEntities/snapshot/entities/snapshot.entity';
import { SnapshotContent } from '../BaseEntities/snapshot/entities/snapshot-content.entity';
import { SnapshotModeration } from '../BaseEntities/snapshot/entities/snapshot-moderation.enum';
import { Project } from '../BaseEntities/project/entities/project.entity';
import { MetadataService } from '../BaseEntities/metadata/metadata.service';
import { LinkGroupProjectService } from '../LinkModules/link-group-project/link-group-project.service';
import { PublishPolicyService } from '../publish-policy/publish-policy.service';
import { ObjectTypes } from '../enum/ObjectTypes';
import { assertProjectRight, WRITE_RIGHTS } from '../utils/project-rights';
import { imageProcessingException, readImage } from '../utils/image-input';
import { safeFetch, SafeFetchError } from '../utils/safe-fetch/safe-fetch';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import {
  CARD_FIELDS,
  CARD_LIMITS,
  CardFields,
  cardDefaults,
  cleanTags,
  thumbnailCandidates,
  withDefaults,
} from './card-defaults';
import { UpdateSnapshotCardDto } from './dto/update-snapshot-card.dto';
import { SetSnapshotListingDto } from './dto/set-snapshot-listing.dto';

export const EXPLORE_DISABLED_MESSAGE = 'Explore is disabled on this instance';
export const NO_SNAPSHOT_CONTENT_MESSAGE =
  'This snapshot has no stored content yet: publish it again before choosing a thumbnail';

/** Thumbnails are stored at most this size (fit inside, webp). */
export const THUMBNAIL_MAX_SIDE = 640;
/** Largest image accepted to make a thumbnail from (upload or download). */
export const THUMBNAIL_SOURCE_MAX_BYTES = 20 * 1024 * 1024;

/** A snapshot's card as its owner sees it in the card editor. */
export interface SnapshotCardView {
  id: number;
  hash: string;
  title: string;
  card: CardFields;
  /** Fields not saved yet, filled with a value taken from the project. */
  defaulted: (keyof CardFields)[];
  listed: boolean;
  termsAcceptedAt: Date | null;
  publishedAt: Date | null;
  moderation: SnapshotModeration;
  /** The snapshot's content is stored in the database (needed for a thumbnail). */
  hasContent: boolean;
  hasThumbnail: boolean;
  /** Owner-only preview path of the thumbnail, or null. */
  thumbnailUrl: string | null;
  /** Images of the project the owner can pick as thumbnail. */
  thumbnailCandidates: string[];
  exploreEnabled: boolean;
}

const toId = (raw: unknown): number => {
  const text = String(raw ?? '');
  if (!/^\d{1,10}$/.test(text) || Number(text) < 1) {
    throw new NotFoundException('Snapshot not found');
  }
  return Number(text);
};

const blankToNull = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text : null;
};

/**
 * The owner's side of Explore: read and edit a snapshot's card, list it or
 * not, and set its thumbnail. Every call checks that the user may edit the
 * snapshot's project (editor or admin), like the other snapshot routes.
 */
@Injectable()
export class SnapshotCardService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(Snapshot)
    private readonly snapshotRepository: Repository<Snapshot>,
    @InjectRepository(SnapshotContent)
    private readonly contentRepository: Repository<SnapshotContent>,
    @InjectRepository(Project)
    private readonly projectRepository: Repository<Project>,
    private readonly linkGroupProjectService: LinkGroupProjectService,
    private readonly metadataService: MetadataService,
    private readonly publishPolicy: PublishPolicyService,
  ) {}

  /** The snapshot and its project id; 404 if missing, 403 without rights. */
  private async ownedSnapshot(userId: number, rawId: unknown) {
    const id = toId(rawId);
    const snapshot = await this.snapshotRepository
      .createQueryBuilder('s')
      .leftJoin('s.project', 'p')
      .addSelect('p.id')
      .where('s.id = :id', { id })
      .getOne();
    if (!snapshot?.project?.id) {
      throw new NotFoundException('Snapshot not found');
    }
    const projectId = snapshot.project.id;
    await assertProjectRight(
      this.linkGroupProjectService,
      userId,
      projectId,
      WRITE_RIGHTS,
    );
    return { snapshot, projectId };
  }

  /** Whether the content row exists and has a thumbnail; never reads the blobs. */
  private async contentState(snapshotId: number) {
    const row = await this.contentRepository
      .createQueryBuilder('c')
      .select('c.snapshotId', 'snapshotId')
      .addSelect('c.thumbnail IS NOT NULL', 'hasThumbnail')
      .where('c.snapshotId = :snapshotId', { snapshotId })
      .getRawOne<{ snapshotId: number; hasThumbnail: number | string }>();
    return {
      hasContent: !!row,
      hasThumbnail: !!row && Number(row.hasThumbnail) === 1,
    };
  }

  private async cardSource(snapshot: Snapshot, projectId: number) {
    const project = await this.projectRepository.findOne({
      where: { id: projectId },
      select: {
        id: true,
        description: true,
        tags: true,
        thumbnailUrl: true,
        userWorkspace: true,
      },
    });
    const metadata = await this.metadataService.getMetadataForObjectId(
      ObjectTypes.PROJECT,
      projectId,
    );
    return {
      project,
      metadataValues: metadata.map((m) => m.metadata).filter(Boolean),
      creator: snapshot.creator,
    };
  }

  async getCard(userId: number, rawId: unknown): Promise<SnapshotCardView> {
    const { snapshot, projectId } = await this.ownedSnapshot(userId, rawId);
    return this.view(snapshot, projectId);
  }

  private async view(
    snapshot: Snapshot,
    projectId: number,
  ): Promise<SnapshotCardView> {
    const source = await this.cardSource(snapshot, projectId);
    const saved = Object.fromEntries(
      CARD_FIELDS.map((field) => [field, snapshot[field] ?? null]),
    ) as unknown as CardFields;
    const { card, defaulted } = withDefaults(saved, cardDefaults(source));
    const { hasContent, hasThumbnail } = await this.contentState(snapshot.id);
    return {
      id: snapshot.id,
      hash: snapshot.hash,
      title: snapshot.title,
      card,
      defaulted,
      listed: snapshot.listed,
      termsAcceptedAt: snapshot.termsAcceptedAt,
      publishedAt: snapshot.publishedAt,
      moderation: snapshot.moderation,
      hasContent,
      hasThumbnail,
      thumbnailUrl: hasThumbnail
        ? `/explore/snapshots/${snapshot.id}/thumbnail?v=${new Date(snapshot.updated_at).getTime()}`
        : null,
      thumbnailCandidates: thumbnailCandidates(source),
      exploreEnabled: await this.publishPolicy.isExploreEnabled(),
    };
  }

  private async reload(snapshotId: number, projectId: number) {
    const snapshot = await this.snapshotRepository.findOneByOrFail({
      id: snapshotId,
    });
    return this.view(snapshot, projectId);
  }

  async updateCard(
    userId: number,
    rawId: unknown,
    dto: UpdateSnapshotCardDto,
  ): Promise<SnapshotCardView> {
    const { snapshot, projectId } = await this.ownedSnapshot(userId, rawId);
    await this.publishPolicy.assertCanPublish(userId, projectId);

    const patch: Partial<Snapshot> = {};
    const sent = (key: keyof UpdateSnapshotCardDto) =>
      Object.prototype.hasOwnProperty.call(dto, key);
    if (sent('title') && blankToNull(dto.title)) {
      patch.title = blankToNull(dto.title)!;
    }
    for (const field of [
      'description',
      'period',
      'institution',
      'authorName',
      'rights',
    ] as const) {
      if (sent(field)) {
        const value = blankToNull(dto[field]);
        patch[field] = value ? value.slice(0, CARD_LIMITS[field]) : null;
      }
    }
    if (sent('tags')) patch.tags = cleanTags(dto.tags);

    const description =
      'description' in patch ? patch.description : snapshot.description;
    if (snapshot.listed && !description) {
      throw new BadRequestException(
        'A snapshot listed in Explore needs a description',
      );
    }
    if (Object.keys(patch).length) {
      await this.snapshotRepository.update(snapshot.id, patch);
    }
    return this.reload(snapshot.id, projectId);
  }

  async setListing(
    userId: number,
    rawId: unknown,
    dto: SetSnapshotListingDto,
  ): Promise<SnapshotCardView> {
    const { snapshot, projectId } = await this.ownedSnapshot(userId, rawId);

    // Leaving Explore is always possible, like deleting.
    if (!dto.listed) {
      if (snapshot.listed) {
        await this.snapshotRepository.update(snapshot.id, { listed: false });
      }
      return this.reload(snapshot.id, projectId);
    }

    if (!(await this.publishPolicy.isExploreEnabled())) {
      throw new ForbiddenException(EXPLORE_DISABLED_MESSAGE);
    }
    await this.publishPolicy.assertCanPublish(userId, projectId);

    const { hasThumbnail } = await this.contentState(snapshot.id);
    const missing: string[] = [];
    if (!blankToNull(snapshot.description)) missing.push('description');
    if (!hasThumbnail) missing.push('thumbnail');
    if (!snapshot.termsAcceptedAt && dto.termsAccepted !== true) {
      missing.push('terms');
    }
    if (missing.length) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: `To list a snapshot in Explore, it needs: ${missing.join(', ')}`,
        missing,
      });
    }

    const now = new Date();
    await this.snapshotRepository.update(snapshot.id, {
      listed: true,
      termsAcceptedAt: snapshot.termsAcceptedAt ?? now,
      publishedAt: snapshot.publishedAt ?? now,
    });
    return this.reload(snapshot.id, projectId);
  }

  /** Thumbnail from an uploaded image. */
  async setThumbnailFromFile(
    userId: number,
    rawId: unknown,
    file: { buffer?: Buffer } | undefined,
  ): Promise<SnapshotCardView> {
    const { snapshot, projectId } = await this.ownedSnapshot(userId, rawId);
    await this.publishPolicy.assertCanPublish(userId, projectId);
    if (!file?.buffer?.length) {
      throw new BadRequestException('No file uploaded.');
    }
    await this.storeThumbnail(snapshot.id, file.buffer);
    return this.reload(snapshot.id, projectId);
  }

  /**
   * Thumbnail from one of the project's images (`thumbnailCandidates`). Any
   * other URL is refused: the backend only downloads images the project
   * already shows, and through safeFetch (no internal address).
   */
  async setThumbnailFromUrl(
    userId: number,
    rawId: unknown,
    url: string,
  ): Promise<SnapshotCardView> {
    const { snapshot, projectId } = await this.ownedSnapshot(userId, rawId);
    await this.publishPolicy.assertCanPublish(userId, projectId);
    const source = await this.cardSource(snapshot, projectId);
    if (!thumbnailCandidates(source).includes(url)) {
      throw new BadRequestException(
        'Pick one of the images offered for this snapshot, or upload one',
      );
    }
    await this.assertHasContent(snapshot.id);

    let image: Buffer;
    try {
      const response = await safeFetch(url, {
        maxBytes: THUMBNAIL_SOURCE_MAX_BYTES,
        headers: { accept: 'image/*' },
      });
      if (!response.ok) {
        throw new SafeFetchError('network', `HTTP ${response.status}`);
      }
      image = response.body;
    } catch (error) {
      // Only the reason: the detail holds the user-chosen URL.
      this.logger.warn(
        'Thumbnail download failed for snapshot ' +
          snapshot.id +
          ': ' +
          (error instanceof SafeFetchError ? error.reason : 'error'),
      );
      throw new UnprocessableEntityException(
        'The image could not be downloaded. Try another one, or upload it.',
      );
    }
    await this.storeThumbnail(snapshot.id, image);
    return this.reload(snapshot.id, projectId);
  }

  /** The stored thumbnail, for the owner's preview (listed or not). */
  async getThumbnail(userId: number, rawId: unknown): Promise<Buffer> {
    const { snapshot } = await this.ownedSnapshot(userId, rawId);
    const row = await this.contentRepository.findOne({
      where: { snapshotId: snapshot.id },
      select: { snapshotId: true, thumbnail: true },
    });
    if (!row?.thumbnail) throw new NotFoundException('No thumbnail');
    return row.thumbnail;
  }

  private async assertHasContent(snapshotId: number) {
    if (!(await this.contentState(snapshotId)).hasContent) {
      throw new ConflictException(NO_SNAPSHOT_CONTENT_MESSAGE);
    }
  }

  /** Converts to webp and writes `snapshot_content.thumbnail`. */
  private async storeThumbnail(snapshotId: number, image: Buffer) {
    await this.assertHasContent(snapshotId);
    let webp: Buffer;
    try {
      webp = await readImage(image)
        .rotate()
        .resize(THUMBNAIL_MAX_SIDE, THUMBNAIL_MAX_SIDE, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 80 })
        .toBuffer();
    } catch (error) {
      throw await imageProcessingException(error, image);
    }
    await this.contentRepository.update({ snapshotId }, { thumbnail: webp });
    // The public thumbnail's ETag and URL version come from updated_at.
    await this.snapshotRepository
      .createQueryBuilder()
      .update(Snapshot)
      .set({ updated_at: () => 'CURRENT_TIMESTAMP(6)' })
      .where('id = :id', { id: snapshotId })
      .execute();
  }
}
