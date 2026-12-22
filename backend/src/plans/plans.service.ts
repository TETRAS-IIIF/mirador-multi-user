import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { Manifest } from '../BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../BaseEntities/media/entities/media.entity';
import { Project } from '../BaseEntities/project/entities/project.entity';
import { Snapshot } from '../BaseEntities/snapshot/entities/snapshot.entity';
import { UserGroup } from '../BaseEntities/user-group/entities/user-group.entity';
import { User } from '../BaseEntities/users/entities/user.entity';
import { LinkGroupProject } from '../LinkModules/link-group-project/entities/link-group-project.entity';
import { LinkManifestGroup } from '../LinkModules/link-manifest-group/entities/link-manifest-group.entity';
import { LinkMediaGroup } from '../LinkModules/link-media-group/entities/link-media-group.entity';
import { LinkUserGroup } from '../LinkModules/link-user-group/entities/link-user-group.entity';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';
import { ErrorCode } from '../utils/error.code';
import { NO_LIMITS, Plan, PLAN_LIMITS, PlanLimits } from './plans';
import { storageUsed } from './storage-used';

type PlanUser = Pick<User, 'mail' | '_isAdmin'>;

/** What is shared: the person whose plan counts is the one who owns it. */
export type Shared = 'project' | 'media' | 'manifest' | 'group';

const LIMIT_MESSAGES: Record<keyof PlanLimits, string> = {
  projects: 'The plan does not allow more projects.',
  storageBytes: 'The storage of the plan is full.',
  fileBytes: 'The file is too large for the plan.',
  people: 'The plan does not allow sharing with more people.',
  publishedProjects: 'The plan does not allow more published projects.',
  apiAccess: 'The plan does not include API access.',
};

/**
 * The user's plan and what it allows. Off (no limit, plan null) unless
 * PLANS_ENABLED=true and SUBSCRIPTION_CHECK_URL is set.
 *
 * A limit only stops something new: after a downgrade, what exists stays, and
 * can be used, edited and deleted.
 */
@Injectable()
export class PlansService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly subscriptions: SubscriptionCheckService,
  ) {}

  isEnabled(): boolean {
    return this.subscriptions.plansEnabled();
  }

  /**
   * The user's plan. Null when plans are off, or unknown and
   * SUBSCRIPTION_CHECK_FAIL_OPEN=true; throws a 503 when it is unknown.
   */
  async planOf(userId: number): Promise<Plan | null> {
    if (!this.isEnabled()) return null;
    const user = await this.user(userId);
    return user ? this.planOfUser(user) : null;
  }

  private async planOfUser(user: PlanUser): Promise<Plan | null> {
    return user._isAdmin ? 'max' : this.subscriptions.planFor(user.mail);
  }

  /** For the profile: never throws, `unknown` when it cannot be read. */
  async planForProfile(user: PlanUser): Promise<Plan | 'unknown' | null> {
    if (!this.isEnabled()) return null;
    try {
      return (await this.planOfUser(user)) ?? 'unknown';
    } catch {
      return 'unknown';
    }
  }

  async limitsOf(userId: number): Promise<PlanLimits> {
    if (!this.isEnabled()) return NO_LIMITS;
    const user = await this.user(userId);
    return user ? this.limitsOfUser(user) : NO_LIMITS;
  }

  private async limitsOfUser(user: PlanUser): Promise<PlanLimits> {
    if (user._isAdmin) return NO_LIMITS;
    const plan = await this.planOfUser(user);
    return plan ? PLAN_LIMITS[plan] : NO_LIMITS;
  }

  async assertCanCreateProject(userId: number): Promise<void> {
    const { projects } = await this.limitsOf(userId);
    if (projects === null) return;
    const owned = await this.db
      .getRepository(Project)
      .count({ where: { ownerId: userId } });
    if (owned >= projects) throw this.refused('projects', projects);
  }

  /** `addedBytes`: size of a file on disk but not in the database yet. */
  async assertCanStore(userId: number, addedBytes: number): Promise<void> {
    const { storageBytes } = await this.limitsOf(userId);
    if (storageBytes === null) return;
    if ((await storageUsed(this.db, userId)) + addedBytes > storageBytes) {
      throw this.refused('storageBytes', storageBytes);
    }
  }

  /** The file of a media was replaced: its creator's storage pays for it. */
  async assertCanReplaceFile(
    mediaId: number,
    oldBytes: number,
    newBytes: number,
  ): Promise<void> {
    if (!this.isEnabled() || newBytes <= oldBytes) return;
    const media = await this.db.getRepository(Media).findOne({
      where: { id: mediaId },
      select: { id: true, idCreator: true },
    });
    // Both files are in the media's folder: the old one is about to go.
    if (media) await this.assertCanStore(media.idCreator, -oldBytes);
  }

  /** The largest upload: the instance's setting, or the plan's when lower. */
  async uploadLimit(
    userId: number,
    instanceBytes: number,
  ): Promise<{ bytes: number; error?: HttpException }> {
    const { fileBytes } = await this.limitsOf(userId);
    if (fileBytes === null || fileBytes >= instanceBytes) {
      return { bytes: instanceBytes };
    }
    return { bytes: fileBytes, error: this.refused('fileBytes', fileBytes) };
  }

  /** Before giving a group (or a user) access to something. */
  async assertCanShare(
    shared: Shared,
    id: number,
    to: { groupId: number } | { userId: number },
  ): Promise<void> {
    if (!this.isEnabled()) return;
    const ownerId = await this.ownerOf(shared, id);
    if (ownerId) await this.assertCanReach(ownerId, to);
  }

  /** Before something of `ownerId` becomes visible to a group or a user. */
  async assertCanReach(
    ownerId: number,
    to: { groupId: number } | { userId: number },
  ): Promise<void> {
    const { people } = await this.limitsOf(ownerId);
    if (people === null) return;
    const reached = await this.peopleReachedBy(ownerId);
    const before = reached.size;
    const added =
      'userId' in to ? [to.userId] : await this.members([to.groupId]);
    for (const userId of added) {
      if (Number(userId) !== Number(ownerId)) reached.add(Number(userId));
    }
    if (reached.size > before && reached.size > people) {
      throw this.refused('people', people);
    }
  }

  /** A project already published can still be updated. */
  async assertCanPublish(projectId: number): Promise<void> {
    if (!this.isEnabled()) return;
    const ownerId = await this.ownerOf('project', projectId);
    if (!ownerId) return;
    const { publishedProjects } = await this.limitsOf(ownerId);
    if (publishedProjects === null) return;
    const rows = await this.db
      .getRepository(Snapshot)
      .createQueryBuilder('snapshot')
      .innerJoin('snapshot.project', 'project')
      .where('project.ownerId = :ownerId', { ownerId })
      .select('DISTINCT project.id', 'id')
      .getRawMany<{ id: number }>();
    const published = new Set(rows.map((row) => Number(row.id)));
    if (
      !published.has(Number(projectId)) &&
      published.size >= publishedProjects
    ) {
      throw this.refused('publishedProjects', publishedProjects);
    }
  }

  async assertApiAccess(user: PlanUser): Promise<void> {
    if (!this.isEnabled()) return;
    if (!(await this.limitsOfUser(user)).apiAccess) {
      throw this.refused('apiAccess');
    }
  }

  async assertCanCreateApiToken(userId: number): Promise<void> {
    if (!(await this.limitsOf(userId)).apiAccess) {
      throw this.refused('apiAccess');
    }
  }

  private user(userId: number) {
    return this.db.getRepository(User).findOne({
      where: { id: userId },
      select: { id: true, mail: true, _isAdmin: true },
    });
  }

  private async ownerOf(shared: Shared, id: number): Promise<number | null> {
    if (shared === 'project' || shared === 'group') {
      const row = await this.db
        .getRepository<Project | UserGroup>(
          shared === 'project' ? Project : UserGroup,
        )
        .findOne({ where: { id }, select: { id: true, ownerId: true } });
      return row?.ownerId ?? null;
    }
    const row = await this.db
      .getRepository<Media | Manifest>(shared === 'media' ? Media : Manifest)
      .findOne({ where: { id }, select: { id: true, idCreator: true } });
    return row?.idCreator ?? null;
  }

  /**
   * Other people who can reach a project, a media or a manifest of the user,
   * or who are in one of the user's groups.
   */
  private async peopleReachedBy(ownerId: number): Promise<Set<number>> {
    const linked = (entity: any, item: string, owner: string) =>
      this.db
        .getRepository(entity)
        .createQueryBuilder('link')
        .innerJoin(`link.${item}`, 'item')
        .innerJoin('link.user_group', 'g')
        .where(`item.${owner} = :ownerId`, { ownerId })
        .select('DISTINCT g.id', 'id')
        .getRawMany<{ id: number }>();
    const [owned, ...links] = await Promise.all([
      this.db
        .getRepository(UserGroup)
        .find({ where: { ownerId }, select: { id: true } }),
      linked(LinkGroupProject, 'project', 'ownerId'),
      linked(LinkMediaGroup, 'media', 'idCreator'),
      linked(LinkManifestGroup, 'manifest', 'idCreator'),
    ]);
    const groups = [...owned, ...links.flat()].map((row) => Number(row.id));
    const people = new Set(await this.members([...new Set(groups)]));
    people.delete(Number(ownerId));
    return people;
  }

  private async members(groupIds: number[]): Promise<number[]> {
    if (groupIds.length === 0) return [];
    const rows = await this.db.getRepository(LinkUserGroup).find({
      where: { user_group: { id: In(groupIds) } },
      relations: { user: true },
      select: { id: true, user: { id: true } },
    });
    return rows.map((row) => Number(row.user.id));
  }

  /** 402, not 403: the user has the rights, the plan is what is missing. */
  private refused(limit: keyof PlanLimits, max?: number): HttpException {
    const statusCode = HttpStatus.PAYMENT_REQUIRED;
    const body = {
      statusCode,
      message: LIMIT_MESSAGES[limit],
      // `error` too: the upload routes' clients read the code there.
      error: ErrorCode.PLAN_LIMIT,
      code: ErrorCode.PLAN_LIMIT,
      limit,
      max: max ?? null,
      subscriptionUrl: process.env.SUBSCRIPTION_PORTAL_URL || null,
    };
    return new HttpException(body, statusCode);
  }
}
