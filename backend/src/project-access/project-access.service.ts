import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';
import { LinkGroupProject } from '../LinkModules/link-group-project/entities/link-group-project.entity';
import { LinkUserGroup } from '../LinkModules/link-user-group/entities/link-user-group.entity';
import { GroupProjectRights, ITEM_RIGHTS_PRIORITY } from '../enum/rights';
import { UserGroupTypes } from '../enum/user-group-types';

/**
 * Who can do what on a project. Depends on the link tables only, so any module
 * can check rights without importing the projects module.
 */
@Injectable()
export class ProjectAccessService {
  constructor(
    @InjectRepository(LinkGroupProject)
    private readonly links: Repository<LinkGroupProject>,
  ) {}

  /**
   * Links of the user's groups (and of their personal group) to projects.
   * Only the project id is loaded: the workspace can weigh megabytes.
   */
  private linksOf(userId: number): SelectQueryBuilder<LinkGroupProject> {
    const query = this.links
      .createQueryBuilder('link')
      .innerJoin('link.project', 'project')
      .addSelect('project.id')
      .innerJoin('link.user_group', 'userGroup');
    const membership = query
      .subQuery()
      .select('1')
      .from(LinkUserGroup, 'member')
      .where('member.user_group = userGroup.id')
      .andWhere('member.user_id = :userId')
      .getQuery();
    return query.where(
      new Brackets((either) =>
        either
          .where('userGroup.ownerId = :userId AND userGroup.type = :personal')
          .orWhere(`EXISTS ${membership}`),
      ),
      { userId, personal: UserGroupTypes.PERSONAL },
    );
  }

  /** The user's link with the highest right on the project, or null. */
  async getHighestRightForProject(
    userId: number,
    projectId: number,
  ): Promise<LinkGroupProject | null> {
    const links = await this.linksOf(userId)
      .andWhere('project.id = :projectId', { projectId })
      .getMany();
    return links.reduce<LinkGroupProject | null>(
      (best, link) => (!best || higher(link.rights, best.rights) ? link : best),
      null,
    );
  }

  /** Every project the user can access, with their highest right on it. */
  async findProjectRights(
    userId: number,
  ): Promise<{ id: number; rights: GroupProjectRights }[]> {
    const best = new Map<number, GroupProjectRights>();
    for (const { project, rights } of await this.linksOf(userId).getMany()) {
      const known = best.get(project.id);
      if (!known || higher(rights, known)) best.set(project.id, rights);
    }
    return Array.from(best, ([id, rights]) => ({ id, rights }));
  }
}

const higher = (a: GroupProjectRights, b: GroupProjectRights) =>
  ITEM_RIGHTS_PRIORITY[a] > ITEM_RIGHTS_PRIORITY[b];
