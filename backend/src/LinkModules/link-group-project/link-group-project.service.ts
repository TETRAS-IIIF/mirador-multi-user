import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateLinkGroupProjectDto } from './dto/create-link-group-project.dto';
import { UpdateLinkGroupProjectDto } from './dto/update-link-group-project.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { LinkGroupProject } from './entities/link-group-project.entity';
import { Repository } from 'typeorm';
import { UserGroup } from '../../BaseEntities/user-group/entities/user-group.entity';
import { GroupProjectRights, ITEM_RIGHTS_PRIORITY } from '../../enum/rights';
import {
  assertCanChangeLink,
  assertCanRemoveLink,
} from '../../utils/sharing-rights';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import { UpdateProjectGroupDto } from './dto/updateProjectGroupDto';
import { ProjectService } from '../../BaseEntities/project/project.service';
import { UserGroupService } from '../../BaseEntities/user-group/user-group.service';
import { AddProjectToGroupDto } from './dto/addProjectToGroupDto';
import { removeProjectToGroupDto } from './dto/removeProjectToGroupDto';
import { CreateProjectDto } from '../../BaseEntities/project/dto/create-project.dto';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import { Project } from '../../BaseEntities/project/entities/project.entity';
import { UpdateAccessToProjectDto } from './dto/updateAccessToProjectDto';
import { ActionType } from '../../enum/actions';
import { UserGroupTypes } from '../../enum/user-group-types';
import {
  assertNotTakenDown,
  SnapshotService,
} from '../../BaseEntities/snapshot/snapshot.service';
import { CreateSnapshotDto } from '../../BaseEntities/snapshot/dto/create-snapshot.dto';
import { uploadDir } from '../../utils/upload-urls';
import * as fs from 'node:fs/promises';
import { format } from 'node:util';
import { generateRandomHash } from '../../utils/hashGenerator';
import { AnnotationPageService } from '../../BaseEntities/annotation-page/annotation-page.service';
import { constructSnapshotWorkspace } from './utils/snapshot.utils';
import {
  snapshotMaxBytes,
  snapshotTooLarge,
} from '../../BaseEntities/snapshot/snapshot-size';

/** Snapshot folder names: generateRandomHash output. */
export const SNAPSHOT_HASH = /^[A-Za-z0-9]+$/;
import { MetadataService } from '../../BaseEntities/metadata/metadata.service';
import { ObjectTypes } from '../../enum/ObjectTypes';

@Injectable()
export class LinkGroupProjectService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(LinkGroupProject)
    private readonly linkGroupProjectRepository: Repository<LinkGroupProject>,
    private readonly projectService: ProjectService,
    private readonly groupService: UserGroupService,
    private readonly linkUserGroupService: LinkUserGroupService,
    private readonly snapshotService: SnapshotService,
    private readonly annotationPageService: AnnotationPageService,
    private readonly metadataService: MetadataService,
  ) {}

  async create(createLinkGroupProjectDto: CreateLinkGroupProjectDto) {
    try {
      const linkGroupProject: LinkGroupProject =
        this.linkGroupProjectRepository.create({
          ...createLinkGroupProjectDto,
        });

      return await this.linkGroupProjectRepository.upsert(linkGroupProject, {
        conflictPaths: ['rights', 'project', 'user_group'],
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating the linkGroupProject',
        error,
      );
    }
  }

  async findOne(id: number) {
    try {
      return await this.linkGroupProjectRepository.findOneBy({ id });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while finding the linkGroupProject',
        error,
      );
    }
  }

  async findAllGroupProjectByUserGroupId(userId: number) {
    try {
      return await this.linkGroupProjectRepository.find({
        where: { user_group: { id: userId } },
        relations: { project: { snapshots: true }, user_group: true },
      });
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while finding Group for this project id : ${userId}`,
        error,
      );
    }
  }

  async update(
    linkGroupId: number,
    updateLinkGroupProjectDto: UpdateLinkGroupProjectDto,
  ) {
    try {
      const done = await this.linkGroupProjectRepository.update(
        linkGroupId,
        updateLinkGroupProjectDto,
      );
      if (done.affected != 1) throw new NotFoundException(linkGroupId);
      return this.findOne(linkGroupId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while updating the linkGroupProject',
        error,
      );
    }
  }

  async duplicateProject(
    projectId: number,
    userId: number,
    { copyAnnotations = true }: { copyAnnotations?: boolean } = {},
  ): Promise<LinkGroupProject> {
    try {
      const originalProject = await this.linkGroupProjectRepository.findOne({
        where: { project: { id: projectId } },
        relations: { project: true, user_group: true },
      });
      if (!originalProject) {
        throw new NotFoundException(`Object with ID ${projectId} not found`);
      }

      const {
        /* eslint-disable @typescript-eslint/no-unused-vars */
        created_at,
        id,
        linkGroupProjectsIds,
        lockedAt,
        lockedByUserId,
        ownerId,
        updated_at,
        /* eslint-enable @typescript-eslint/no-unused-vars */
        ...dataToDuplicate
      } = originalProject.project;

      const duplicatedProject = await this.createProject({
        ownerId: userId,
        ...dataToDuplicate,
      });
      const newProjectId = duplicatedProject.project.id;

      try {
        await this.metadataService.duplicateMetadata(
          ObjectTypes.PROJECT,
          originalProject.project.id,
          newProjectId,
        );
        // Last, and in one transaction: on failure nothing of it is left.
        if (copyAnnotations) {
          await this.annotationPageService.copyProjectAnnotations(
            originalProject.project.id,
            newProjectId,
          );
        }
      } catch (error) {
        // No half copy: a duplicate without its annotations looks complete.
        await this.deleteProject(newProjectId).catch((cleanupError) =>
          this.logger.error(
            `Duplicate project ${newProjectId} not removed after a failed copy: ${cleanupError.message}`,
            cleanupError.stack,
          ),
        );
        throw error;
      }

      return duplicatedProject;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async getProjectRelations(projectId: number) {
    try {
      const listOfGroups = await this.linkGroupProjectRepository.find({
        where: { project: { id: projectId } },
        relations: { user_group: true },
      });

      return await Promise.all(
        listOfGroups.map(async (group) => {
          const personalOwnerGroup =
            await this.groupService.findUserPersonalGroup(
              group.user_group.ownerId,
            );

          return { ...group, personalOwnerGroupId: personalOwnerGroup.id };
        }),
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async removeProjectFromUser(projectId: number, userId: number) {
    try {
      const personalGroup =
        await this.groupService.findUserPersonalGroup(userId);
      return await this.RemoveProjectToGroup({
        projectId: projectId,
        groupId: personalGroup.id,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async UpdateRelation(
    project_Id: number,
    user_group_Id: number,
    updatedRights: GroupProjectRights,
  ) {
    try {
      // Fetch the LinkGroupProject entity
      const linkGroupToUpdate = await this.linkGroupProjectRepository.findOne({
        where: {
          user_group: { id: user_group_Id },
          project: { id: project_Id },
        },
      });

      // Ensure that the entity exists
      if (!linkGroupToUpdate) {
        throw new NotFoundException('No matching LinkGroupProject found');
      }

      linkGroupToUpdate.rights = updatedRights;
      const updatedData =
        await this.linkGroupProjectRepository.save(linkGroupToUpdate);

      return updatedData;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async removeProjectGroupRelation(projectId: number, group: UserGroup) {
    try {
      const done = await this.linkGroupProjectRepository.delete({
        project: { id: projectId },
        user_group: { id: group.id },
      });
      if (done.affected != 1) throw new NotFoundException(projectId);
      return done;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while removing the linkGroupProject',
        error,
      );
    }
  }

  async updateProject(dto: UpdateProjectGroupDto) {
    try {
      let projectToReturn;
      if (dto.rights && dto.group) {
        await this.UpdateRelation(dto.project.id, dto.group.id, dto.rights);
        await this.projectService.update(dto.project.id, dto.project);
        projectToReturn = await this.getProjectRelations(dto.id);
      } else {
        projectToReturn = await this.projectService.update(
          dto.project.id,
          dto.project,
        );
      }
      return projectToReturn;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async updateAccessToProject(
    updateAccessToProjectDto: UpdateAccessToProjectDto,
    userId: number,
  ) {
    const { projectId, groupId, rights } = updateAccessToProjectDto;
    try {
      const userRightOnProject = await this.getHighestRightForProject(
        userId,
        projectId,
      );
      const linkGroupToUpdate = await this.linkGroupProjectRepository.findOne({
        where: {
          project: { id: projectId },
          user_group: { id: groupId },
        },
      });
      if (!linkGroupToUpdate) {
        throw new NotFoundException(
          `No access to project ${projectId} for group ${groupId}`,
        );
      }
      assertCanChangeLink(
        userRightOnProject?.rights,
        linkGroupToUpdate.rights,
        rights,
      );
      return await this.linkGroupProjectRepository.update(
        linkGroupToUpdate.id,
        { rights },
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while trying to update access to project with id ${projectId} to group with id: ${groupId}`,
        error,
      );
    }
  }

  async addProjectToGroup(dto: AddProjectToGroupDto) {
    const { groupId, projectId } = dto;
    try {
      const userGroup = await this.groupService.findOne(groupId);
      if (!userGroup) {
        throw new NotFoundException(`Group with id ${groupId} not found`);
      }
      const project = await this.projectService.findOne(projectId);
      if (!project) {
        throw new NotFoundException(`Project with id ${projectId} not found`);
      }
      await this.create({
        rights: dto.rights ? dto.rights : GroupProjectRights.READER,
        user_group: userGroup,
        project: project,
      });
      return await this.findAllGroupProjectByUserGroupId(projectId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while trying to add project id ${dto.projectId} to group id: ${dto.groupId}`,
        error,
      );
    }
  }

  async deleteProject(project_id: number) {
    try {
      const projectRelation = await this.getProjectRelations(project_id);
      for (const linkGroupProject of projectRelation) {
        await this.RemoveProjectToGroup({
          projectId: project_id,
          groupId: linkGroupProject.user_group.id,
        });
      }
      return await this.projectService.remove(project_id);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async RemoveProjectToGroup(dto: removeProjectToGroupDto) {
    try {
      const linkGroupProjects = await this.findAllGroupProjectByUserGroupId(
        dto.groupId,
      );

      const projectId = Number(dto.projectId);
      const projectToRemove = linkGroupProjects.find(
        (linkGroupProject) => linkGroupProject.project.id == projectId,
      );
      const groupToRemove = await this.groupService.findOne(dto.groupId);
      if (!projectToRemove) {
        throw new NotFoundException(
          `No association between Project with ID ${dto.projectId} and group with ID ${dto.groupId}`,
        );
      }
      return await this.removeProjectGroupRelation(
        projectToRemove.project.id,
        groupToRemove,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while removing project id : ${dto.projectId} from group id ${dto.groupId}`,
        error,
      );
    }
  }

  async getProjectRightForUser(userGroupId: number, projectId: number) {
    try {
      const project = await this.findAllGroupProjectByUserGroupId(userGroupId);

      return project.find(
        (linkGroupProject) => linkGroupProject.project.id == projectId,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async searchForUserGroupProjectWithPartialProjectName(
    partialUserName: string,
    userGroupId: number,
  ) {
    try {
      const arrayOfProjects =
        await this.projectService.findProjectsByPartialNameAndUserGroup(
          partialUserName,
          userGroupId,
        );
      const userProjects = [];
      for (const projets of arrayOfProjects) {
        const userPorject = await this.getProjectRightForUser(
          userGroupId,
          projets.id,
        );
        userProjects.push(userPorject);
      }
      return userProjects;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  async createProject(dto: CreateProjectDto) {
    try {
      const userPersonalGroup =
        await this.linkUserGroupService.findUserPersonalGroup(dto.ownerId);
      if (!userPersonalGroup) {
        throw new NotFoundException(
          `there is no user personal group for : ${dto.ownerId}`,
        );
      }
      const project = await this.projectService.create({
        ...dto,
        metadata: { ...dto.metadata, creator: userPersonalGroup.title },
      });
      await this.addProjectToGroup({
        groupId: userPersonalGroup.id,
        projectId: project.id,
        rights: GroupProjectRights.ADMIN,
      });
      return await this.getProjectRightForUser(
        userPersonalGroup.id,
        project.id,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while creating project',
        error,
      );
    }
  }

  async findAllUserProjects(userId: number) {
    try {
      const usersGroups =
        await this.linkUserGroupService.findALlGroupsForUser(userId);
      const projectsMap: Map<
        number,
        Project & { rights: string; share?: string }
      > = new Map();
      const ownerGroups = new Map<number, Promise<UserGroup | null>>();
      const ownerGroupOf = (ownerId: number) => {
        if (!ownerGroups.has(ownerId)) {
          ownerGroups.set(
            ownerId,
            this.groupService.findUserPersonalGroup(ownerId),
          );
        }
        return ownerGroups.get(ownerId);
      };

      for (const usersGroup of usersGroups) {
        const groupProjects = await this.findAllGroupProjectByUserGroupId(
          usersGroup.id,
        );
        for (const groupProject of groupProjects) {
          const projectId = groupProject.project.id;
          const currentRights = ITEM_RIGHTS_PRIORITY[groupProject.rights] || 0;

          const existingProject = projectsMap.get(projectId);
          const personalOwnerGroup = await ownerGroupOf(
            groupProject.project.ownerId,
          );
          if (personalOwnerGroup !== null) {
            const projectData = {
              ...groupProject.project,
              rights: groupProject.rights,
              shared: Number(groupProject.project.ownerId) !== Number(userId),
              ...(groupProject.user_group.type ===
                UserGroupTypes.MULTI_USER && {
                share: 'group',
              }),
              personalOwnerGroupId: personalOwnerGroup.id,
            };

            if (
              !existingProject ||
              currentRights > ITEM_RIGHTS_PRIORITY[existingProject.rights]
            ) {
              projectsMap.set(projectId, projectData);
            }
          } else {
            const error = new Error(
              `personalOwnerGroup.id === null has been detected with personalOwnerGroup : ${personalOwnerGroup}`,
            );
            this.logger.error(error.message, error.stack);
          }
        }
      }

      return Array.from(projectsMap.values());
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while finding project for userId: ${userId}`,
        error,
      );
    }
  }

  async getHighestRightForProject(userId: number, projectId: number) {
    const userPersonalGroup: UserGroup =
      await this.groupService.findUserPersonalGroup(userId);

    const userGroups: UserGroup[] =
      await this.linkUserGroupService.findALlGroupsForUser(userId);
    const allGroups = [...userGroups, userPersonalGroup];
    let linkEntities = [];
    for (const group of allGroups) {
      const linkGroups = await this.linkGroupProjectRepository.find({
        where: {
          user_group: { id: group.id },
          project: { id: projectId },
        },
        relations: { project: true, user_group: true },
      });
      linkEntities = linkEntities.concat(linkGroups);
    }

    if (linkEntities.length === 0) {
      return null;
    }

    return linkEntities.reduce((prev, current) => {
      const prevRight = ITEM_RIGHTS_PRIORITY[prev.rights] || 0;
      const currentRight = ITEM_RIGHTS_PRIORITY[current.rights] || 0;
      return currentRight > prevRight ? current : prev;
    }, linkEntities[0]);
  }

  /**
   * Removes the access of a group to a project on behalf of `userId`. Your own
   * personal group can always be removed; another group only by an editor
   * or admin, and never a link above the caller's rights (403). A group
   * without access to the project gives a 404.
   */
  async removeAccessAs(projectId: number, groupId: number, userId: number) {
    const id = Number(projectId);
    groupId = Number(groupId);
    const personalGroup = await this.groupService.findUserPersonalGroup(userId);
    const ownLink = personalGroup?.id === groupId;
    const callerLink = await this.getHighestRightForProject(userId, id);
    assertCanRemoveLink(callerLink?.rights, null, ownLink);
    const link = await this.linkGroupProjectRepository.findOne({
      where: { project: { id }, user_group: { id: groupId } },
    });
    if (!link) {
      throw new NotFoundException(
        `No access to project ${id} for group ${groupId}`,
      );
    }
    assertCanRemoveLink(callerLink?.rights, link.rights, ownLink);
    return this.removeProjectGroupRelation(id, { id: groupId } as UserGroup);
  }

  async checkPolicies(
    action: string,
    userId: number,
    projectId: number,
    callback: (linkEntity: LinkGroupProject) => any,
  ) {
    try {
      const linkEntity = await this.getHighestRightForProject(
        userId,
        projectId,
      );

      if (!linkEntity) {
        throw new ForbiddenException(
          'User does not have access to this project or the project does not exist',
        );
      }
      switch (action) {
        case ActionType.READ:
          if (
            [
              GroupProjectRights.READER,
              GroupProjectRights.ADMIN,
              GroupProjectRights.EDITOR,
            ].includes(linkEntity.rights)
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.UPDATE:
          if (
            [GroupProjectRights.ADMIN, GroupProjectRights.EDITOR].includes(
              linkEntity.rights,
            )
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.DELETE:
          if (linkEntity.rights === GroupProjectRights.ADMIN) {
            return callback(linkEntity);
          }
          break;

        default:
          throw new InternalServerErrorException('Invalid action');
      }
      throw new ForbiddenException('User is not allowed to do this action');
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(`an error occurred`, error);
    }
  }

  /**
   * The snapshot workspace of a project as it is now, as the JSON text that is
   * stored and served (the backend never parses it again, spec
   * root_repo_claude#37 §5). 400 when the project has no workspace, 413 over
   * the size limit.
   */
  private async snapshotWorkspaceText(project: Project): Promise<string> {
    const projectAnnotationPages =
      await this.annotationPageService.findAllProjectAnnotation(project.id);

    const snapshotWorkspace = constructSnapshotWorkspace(
      projectAnnotationPages,
      project.userWorkspace,
    );
    if (!snapshotWorkspace) {
      throw new BadRequestException(
        'No workspace found for snapshot. Please ensure the project has valid workspace data.',
      );
    }

    const workspaceText = JSON.stringify({
      generated_at: Date.now(),
      workspace: snapshotWorkspace,
    });
    const size = Buffer.byteLength(workspaceText, 'utf8');
    const maxSize = snapshotMaxBytes();
    if (size > maxSize) {
      throw snapshotTooLarge(size, maxSize);
    }
    return workspaceText;
  }

  async generateProjectSnapshot(
    createSnapshotDto: CreateSnapshotDto,
    creatorId: number,
  ) {
    try {
      const project = await this.projectService.findOne(
        createSnapshotDto.projectId,
      );
      const creator = await this.groupService.findUserPersonalGroup(creatorId);
      const workspaceText = await this.snapshotWorkspaceText(project);

      return await this.snapshotService.createSnapshotWithContent(
        {
          ...createSnapshotDto,
          projectId: project.id,
          hash: generateRandomHash(),
          creator: creator.title,
        },
        workspaceText,
      );
    } catch (error) {
      if (error.name === 'EntityNotFoundError') {
        throw new NotFoundException(
          'Project or user not found. Please verify the project exists.',
        );
      }
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        'An unexpected error occurred while creating snapshot. Please try again later.',
      );
    }
  }

  /**
   * Removes the folder a snapshot was written to before snapshots moved to
   * the database, once its content is in the database (after the commit): the
   * old file would be stale. Nothing happens when there is no folder. A
   * failure only logs a warning: the database row is what is served, and
   * `snapshots-move-to-db --restore-files --apply` rewrites files from it.
   */
  private async removeLegacySnapshotFolder(snapshot: {
    id: number;
    hash: string;
  }) {
    // Only a plain hash names a snapshot folder: never let an empty or odd
    // value turn into a recursive delete of the upload folder itself.
    if (!SNAPSHOT_HASH.test(snapshot.hash ?? '')) return;
    try {
      await fs.rm(uploadDir(snapshot.hash), { recursive: true, force: true });
    } catch (fsError) {
      this.logger.warn(
        format(
          'Snapshot %s updated, but its old folder could not be removed: %s',
          snapshot.id,
          fsError?.message,
        ),
      );
    }
  }

  /**
   * Replaces a snapshot's content with the project as it is now. The hash
   * (so the public link), title, Explore card, listing, moderation and
   * thumbnail stay; `updated_at` moves, so ETags and caches change.
   * 404 when the snapshot is not in this project, 409 when an administrator
   * took it down, 400 without workspace, 413 over the size limit.
   */
  async republishSnapshot(snapshotId: number, projectId: number) {
    const snapshot = await this.projectSnapshot(snapshotId, projectId);
    // Checked again under a row lock when the content is written.
    assertNotTakenDown(snapshot);
    try {
      const project = await this.projectService.findOne(Number(projectId));
      const workspaceText = await this.snapshotWorkspaceText(project);
      const updated = await this.snapshotService.replaceContent(
        snapshot.id,
        workspaceText,
      );
      await this.removeLegacySnapshotFolder(snapshot);
      return updated;
    } catch (error) {
      if (error.name === 'EntityNotFoundError') {
        throw new NotFoundException(
          'Project not found. Please verify the project exists.',
        );
      }
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        'An unexpected error occurred while updating snapshot. Please try again later.',
      );
    }
  }

  /** The snapshot, or 404 when it does not exist or belongs to another project. */
  private async projectSnapshot(snapshotId: number, projectId: number) {
    const snapshot = await this.snapshotService.findOneInProject(
      Number(snapshotId),
      Number(projectId),
    );
    if (!snapshot) {
      throw new NotFoundException(
        `Snapshot ${snapshotId} not found in project ${projectId}`,
      );
    }
    return snapshot;
  }

  /**
   * Renames a snapshot. Its workspace.json is left as generated: a snapshot is
   * a frozen copy of the project, and the UI only offers a rename.
   */
  async updateSnapshot(title: string, snapshotId: number, projectId: number) {
    const snapshot = await this.projectSnapshot(snapshotId, projectId);
    try {
      return await this.snapshotService.updateSnapshot(snapshot.id, {
        ...snapshot,
        title,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while updating snapshot`,
        error,
      );
    }
  }

  async deleteSnapshot(snapshotId: number, projectId: number) {
    const snapshot = await this.projectSnapshot(snapshotId, projectId);
    try {
      // The content row goes with the snapshot row (ON DELETE CASCADE). A
      // snapshot published before snapshots moved to the database may still
      // have its folder: remove it too.
      // Only a plain hash names a snapshot folder: never let an empty or odd
      // value turn into a recursive delete of the upload folder itself.
      if (SNAPSHOT_HASH.test(snapshot.hash ?? '')) {
        const uploadPath = uploadDir(snapshot.hash);
        try {
          await fs.rm(uploadPath, { recursive: true, force: true });
        } catch (fsError) {
          // Don't let a filesystem cleanup failure (e.g. permissions) block
          // deletion of the snapshot record itself.
          this.logger.error(
            `Failed to remove snapshot directory ${uploadPath}: ${fsError.message}`,
            fsError.stack,
          );
        }
      } else {
        this.logger.warn(
          `Snapshot ${snapshot.id} has no valid hash: files left in place`,
        );
      }
      return await this.snapshotService.deleteSnapshot(snapshot.id);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while deleting snapshot`,
        error,
      );
    }
  }

  async lockProject(projectId: number, lock: boolean, userId: number) {
    try {
      return await this.projectService.lockProject(projectId, lock, userId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(`an error occurred`, error);
    }
  }

  async isProjectLocked(
    projectId: number,
    userId: number,
  ): Promise<boolean | number> {
    const SELF_LOCK = -1;
    try {
      const project = await this.projectService.findOne(projectId);
      if (!project) {
        throw new NotFoundException(`Project with ID ${projectId} not found`);
      }
      if (project.lockedByUserId === null && project.lockedAt === null) {
        return false;
      }
      // user is the one who locked the project → return an explicit signal
      if (userId === project.lockedByUserId) {
        return SELF_LOCK;
      }
      const now = Date.now();
      const isLockRelevant =
        now - 2 * 60 * 1000 < new Date(project.lockedAt).getTime();
      if (isLockRelevant) {
        return project.lockedByUserId;
      }
      return false;
    } catch (error) {
      this.logger.error(
        `Error checking project lock: ${error.message}`,
        error.stack,
      );
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while checking project lock',
        error,
      );
    }
  }
}
