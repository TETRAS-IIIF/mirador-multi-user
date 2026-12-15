import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Not } from 'typeorm';
import { Project } from '../project/entities/project.entity';
import { Manifest } from '../manifest/entities/manifest.entity';
import { Media } from '../media/entities/media.entity';
import { mediaOrigin } from '../../enum/origins';
import { inUploadFolder } from '../../utils/upload-folder';
import { folderSize } from '../../utils/folder-size';

/** Limits of the user's plan; null: no limit. Filled by subscriptions later. */
export type UsageLimits = {
  projects: number | null;
  manifests: number | null;
  media: number | null;
  storageBytes: number | null;
};

export type UserUsage = {
  /** Projects the user owns. */
  projects: number;
  /** Manifests and media the user created. */
  manifests: number;
  media: number;
  /** Media in the trash: still on disk until purged. */
  mediaInTrash: number;
  /** Disk used by the files of those media (trash included) and manifests. */
  storageBytes: number;
  limits: UsageLimits;
  /** When the figures were computed (they are cached a few minutes). */
  computedAt: string;
};

const CACHE_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 5000;
const NO_LIMITS: UsageLimits = {
  projects: null,
  manifests: null,
  media: null,
  storageBytes: null,
};

/** What a user owns and how much disk it takes, for the settings page. */
@Injectable()
export class UserUsageService {
  private readonly cache = new Map<number, UserUsage>();

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async getUsage(userId: number): Promise<UserUsage> {
    const cached = this.cache.get(userId);
    if (cached && Date.now() - Date.parse(cached.computedAt) < CACHE_MS) {
      return cached;
    }
    const usage = await this.compute(userId);
    if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.clear();
    this.cache.set(userId, usage);
    return usage;
  }

  private async compute(userId: number): Promise<UserUsage> {
    const media = this.db.getRepository(Media);
    const [projects, manifests, mediaCount, mediaInTrash, folders] =
      await Promise.all([
        this.db.getRepository(Project).count({ where: { ownerId: userId } }),
        this.db.getRepository(Manifest).count({ where: { idCreator: userId } }),
        media.count({ where: { idCreator: userId } }),
        media.count({
          where: { idCreator: userId, deletedAt: Not(IsNull()) },
          withDeleted: true,
        }),
        this.uploadFolders(userId),
      ]);
    let storageBytes = 0;
    for (const hash of folders) {
      let folder: string;
      try {
        folder = inUploadFolder(hash);
      } catch {
        continue; // A hash that would leave the upload folder: not counted.
      }
      storageBytes += await folderSize(folder);
    }
    return {
      projects,
      manifests,
      media: mediaCount,
      mediaInTrash,
      storageBytes,
      limits: NO_LIMITS,
      computedAt: new Date().toISOString(),
    };
  }

  /** Upload folders (hashes) of the user's uploaded media and stored manifests. */
  private async uploadFolders(userId: number): Promise<Set<string>> {
    const [mediaRows, manifestRows] = await Promise.all([
      this.db.getRepository(Media).find({
        where: {
          idCreator: userId,
          origin: mediaOrigin.UPLOAD,
          hash: Not(IsNull()),
        },
        select: { id: true, hash: true },
        withDeleted: true,
      }),
      this.db.getRepository(Manifest).find({
        where: { idCreator: userId, hash: Not(IsNull()) },
        select: { id: true, hash: true },
      }),
    ]);
    return new Set(
      [...mediaRows, ...manifestRows]
        .map((row) => row.hash)
        .filter((hash): hash is string => Boolean(hash)),
    );
  }
}
