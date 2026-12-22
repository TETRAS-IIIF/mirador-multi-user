import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Not } from 'typeorm';
import { Project } from '../project/entities/project.entity';
import { Manifest } from '../manifest/entities/manifest.entity';
import { Media } from '../media/entities/media.entity';
import { Plan } from '../../plans/plans';
import { PlansService } from '../../plans/plans.service';
import { storageUsed } from '../../plans/storage-used';

/** Limits of the user's plan; null: no limit. */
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
  /** Null: no plans here. `unknown`: it could not be read just now. */
  plan: Plan | 'unknown' | null;
  /** Where to change plan; null without plans or without such a page. */
  subscriptionUrl: string | null;
  /** When the figures were computed (they are cached a few minutes). */
  computedAt: string;
};

type UsageFigures = Omit<UserUsage, 'limits' | 'plan' | 'subscriptionUrl'>;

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
  private readonly cache = new Map<number, UsageFigures>();

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly plans: PlansService,
  ) {}

  /** The figures may be a few minutes old; the plan and limits are current. */
  async getUsage(userId: number): Promise<UserUsage> {
    const [figures, limits, plan] = await Promise.all([
      this.figures(userId),
      this.plans.limitsOf(userId).catch(() => null),
      this.plans.planOf(userId).catch(() => 'unknown' as const),
    ]);
    return {
      ...figures,
      plan: plan ?? (this.plans.isEnabled() ? 'unknown' : null),
      subscriptionUrl: this.plans.isEnabled()
        ? process.env.SUBSCRIPTION_PORTAL_URL || null
        : null,
      limits: {
        ...NO_LIMITS,
        projects: limits?.projects ?? null,
        storageBytes: limits?.storageBytes ?? null,
      },
    };
  }

  private async figures(userId: number): Promise<UsageFigures> {
    const cached = this.cache.get(userId);
    if (cached && Date.now() - Date.parse(cached.computedAt) < CACHE_MS) {
      return cached;
    }
    const usage = await this.compute(userId);
    if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.clear();
    this.cache.set(userId, usage);
    return usage;
  }

  private async compute(userId: number): Promise<UsageFigures> {
    const media = this.db.getRepository(Media);
    const [projects, manifests, mediaCount, mediaInTrash, storageBytes] =
      await Promise.all([
        this.db.getRepository(Project).count({ where: { ownerId: userId } }),
        this.db.getRepository(Manifest).count({ where: { idCreator: userId } }),
        media.count({ where: { idCreator: userId } }),
        media.count({
          where: { idCreator: userId, deletedAt: Not(IsNull()) },
          withDeleted: true,
        }),
        storageUsed(this.db, userId),
      ]);
    return {
      projects,
      manifests,
      media: mediaCount,
      mediaInTrash,
      storageBytes,
      computedAt: new Date().toISOString(),
    };
  }
}
