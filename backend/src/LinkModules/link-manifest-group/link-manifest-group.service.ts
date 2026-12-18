import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LinkManifestGroup } from './entities/link-manifest-group.entity';
import { Repository } from 'typeorm';
import { ITEM_RIGHTS_PRIORITY, ManifestGroupRights } from '../../enum/rights';
import { grantLink } from '../../utils/grant-link';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import {
  assertCanChangeLink,
  assertCanRemoveLink,
} from '../../utils/sharing-rights';
import { Manifest } from '../../BaseEntities/manifest/entities/manifest.entity';
import { UserGroup } from '../../BaseEntities/user-group/entities/user-group.entity';
import { ManifestService } from '../../BaseEntities/manifest/manifest.service';
import { UserGroupService } from '../../BaseEntities/user-group/user-group.service';
import { AddManifestToGroupDto } from './dto/add-manifest-to-group.dto';
import * as fs from 'fs';
import { UpdateManifestGroupRelation } from './dto/update-manifest-group-Relation';
import { UpdateManifestDto } from '../../BaseEntities/manifest/dto/update-manifest.dto';
import { ActionType } from '../../enum/actions';
import * as path from 'node:path';
import { manifestOrigin } from '../../enum/origins';
import { UPLOAD_FOLDER } from '../../utils/constants';
import { inUploadFolder } from '../../utils/upload-folder';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import { UserGroupTypes } from '../../enum/user-group-types';
import { safeFetch } from '../../utils/safe-fetch/safe-fetch';
import { checkManifestBeforeSave } from '../../utils/iiif-validation/manifest-validation-mode';

@Injectable()
export class LinkManifestGroupService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(LinkManifestGroup)
    private readonly linkManifestGroupRepository: Repository<LinkManifestGroup>,
    private readonly manifestService: ManifestService,
    private readonly groupService: UserGroupService,
    private readonly linkUserGroupService: LinkUserGroupService,
  ) {}

  async createManifest(createManifestDto) {
    try {
      const { url } = createManifestDto;

      if (url) {
        let manifestData: any;
        try {
          const response = await safeFetch(url);
          if (!response.ok) {
            throw new Error(`Received status ${response.status}`);
          }
          manifestData = response.json();
          if (
            createManifestDto.origin === manifestOrigin.CREATE &&
            (!manifestData?.['@context'] ||
              !(manifestData?.['@id'] || manifestData?.id) ||
              manifestData?.type !== 'Manifest')
          ) {
            throw new BadRequestException(
              'URL does not point to a valid IIIF manifest.',
            );
          }
        } catch (error) {
          if (error instanceof BadRequestException) throw error;
          // Details stay in the logs: they may describe internal hosts.
          this.logger.error(
            `Manifest URL could not be fetched: ${error.detail ?? error.message}`,
            error.stack,
          );
          throw new BadRequestException(
            'Invalid IIIF manifest URL: it could not be fetched or is not JSON.',
          );
        }
      }

      const userGroup = await this.groupService.findUserPersonalGroup(
        createManifestDto.idCreator,
      );
      const manifestCreation = await this.manifestService.create({
        origin: createManifestDto.origin,
        description: createManifestDto.description,
        title: createManifestDto.title,
        idCreator: createManifestDto.idCreator,
        url: createManifestDto.url ? createManifestDto.url : null,
        path: createManifestDto.path ? createManifestDto.path : null,
        hash: createManifestDto.hash ? createManifestDto.hash : null,
        metadata: {},
      });
      return this.create({
        ...createManifestDto,
        manifest: manifestCreation,
        user_group: userGroup,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof BadRequestException) {
        throw error;
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while creating linkGroupManifest, ${error.message}`,
      );
    }
  }

  async create(createLinkGroupManifestDto) {
    try {
      const linkGroupManifest: LinkManifestGroup =
        this.linkManifestGroupRepository.create({
          manifest: createLinkGroupManifestDto.manifest,
          user_group: createLinkGroupManifestDto.user_group,
          rights: createLinkGroupManifestDto.rights,
        });
      return await grantLink(
        this.linkManifestGroupRepository,
        linkGroupManifest,
        ['manifest', 'user_group'],
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while creating linkGroupManifest, ${error.message}`,
      );
    }
  }

  async addManifestToGroup(addManifestToGroupDto: AddManifestToGroupDto) {
    const { userGroupId, manifestId } = addManifestToGroupDto;
    try {
      const manifestsForGroup = [];
      const manifest = await this.manifestService.findOne(manifestId);
      const group = await this.groupService.findOne(userGroupId);
      if (!group) {
        throw new NotFoundException(`Group with id ${userGroupId} not found`);
      }
      if (!manifest) {
        throw new NotFoundException(`Manifest with id ${manifestId} not found`);
      }
      await this.create({
        rights: addManifestToGroupDto.rights
          ? addManifestToGroupDto.rights
          : ManifestGroupRights.READER,
        user_group: group,
        manifest: manifest,
      });

      const groupForManifest = await this.getAllManifestsGroup(manifestId);
      manifestsForGroup.push(groupForManifest);
      return manifestsForGroup;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof NotFoundException) {
        throw error;
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An Error occurred while adding manifests to userGroup with id ${userGroupId} : ${error.message}`,
      );
    }
  }

  async getAllManifestsGroup(manifestId: number) {
    try {
      return await this.findAllUserGroupByManifestId(manifestId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while getting all manifests group',
        error.message,
      );
    }
  }

  async updateManifest(updateManifestDto: UpdateManifestDto) {
    try {
      return await this.manifestService.update(
        updateManifestDto.id,
        updateManifestDto,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while updating manifest with id ${updateManifestDto.id}`,
        error.message,
      );
    }
  }

  private writeJsonFile(filePath: string, data: any): void {
    try {
      const absolutePath = path.resolve(filePath);
      fs.writeFileSync(absolutePath, JSON.stringify(data, null, 2), 'utf-8');
    } catch (error) {
      throw new Error(`Error writing file at ${filePath}: ${error.message}`);
    }
  }

  /**
   * Replaces the JSON file of a manifest stored in MMU (uploaded or
   * created). The file's location comes from the database and must stay
   * inside the upload folder; linked manifests cannot be changed. The JSON
   * is checked as IIIF first (see checkManifestBeforeSave).
   */
  async updateManifestJson(manifestId: number, json: unknown) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      throw new BadRequestException('json must be a IIIF manifest object.');
    }
    const manifest = await this.manifestService.findOne(manifestId);
    if (!manifest) {
      throw new NotFoundException(`Manifest ${manifestId} not found`);
    }
    if (manifest.origin === manifestOrigin.LINK) {
      throw new UnsupportedMediaTypeException(
        "Manifests linked can't be updated",
      );
    }
    const root = path.resolve(UPLOAD_FOLDER);
    const target = path.resolve(root, manifest.hash ?? '', manifest.path ?? '');
    if (!target.startsWith(root + path.sep)) {
      throw new BadRequestException('Invalid manifest location.');
    }
    // IIIF check (MANIFEST_VALIDATION): a 400 in reject mode, otherwise the
    // problems are returned with the usual answer.
    const validation = checkManifestBeforeSave(json);
    try {
      this.writeJsonFile(target, json);
      return {
        message: 'JSON file replaced successfully',
        ...(validation ? { validation } : {}),
      };
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while updating manifest with ID ${manifestId}`,
      );
    }
  }

  async removeManifest(manifestId: number) {
    try {
      const manifestToRemove = await this.manifestService.findOne(manifestId);
      if (!manifestToRemove) {
        throw new HttpException('Manifest not found', HttpStatus.NOT_FOUND);
      }
      if (
        manifestToRemove.origin === manifestOrigin.UPLOAD ||
        manifestToRemove.origin === manifestOrigin.CREATE
      ) {
        const dirPath = inUploadFolder(manifestToRemove.hash);
        const filePath = inUploadFolder(
          manifestToRemove.hash,
          manifestToRemove.path,
        );
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
          if (fs.existsSync(dirPath) && fs.readdirSync(dirPath).length === 0) {
            fs.rmdirSync(dirPath);
          }
        }
      }
      await this.manifestService.remove(manifestId);
      return {
        status: HttpStatus.OK,
        message: 'File and associated records deleted successfully',
      };
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while removing manifest with id ${manifestId}`,
        error.message,
      );
    }
  }

  async updateAccessToManifest(
    updateManifestGroupRelation: UpdateManifestGroupRelation,
    userId: number,
  ) {
    const { manifestId, userGroupId, rights } = updateManifestGroupRelation;
    try {
      const userRightsOnManifest = await this.getHighestRightForManifest(
        userId,
        manifestId,
      );
      // Only an existing link can be changed here; sharing goes through
      // /manifest/add, which caps the granted rights.
      const linkToUpdate = await this.linkManifestGroupRepository.findOne({
        where: {
          manifest: { id: manifestId },
          user_group: { id: userGroupId },
        },
      });
      if (!linkToUpdate) {
        throw new NotFoundException(
          `No access to manifest ${manifestId} for group ${userGroupId}`,
        );
      }
      assertCanChangeLink(
        userRightsOnManifest?.rights,
        linkToUpdate.rights,
        rights,
      );
      return await this.linkManifestGroupRepository.update(linkToUpdate.id, {
        rights,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while updating access to manifest with id ${manifestId}, for the group with id ${userGroupId}`,
        error.message,
      );
    }
  }

  async removeAccessToManifest(manifestId: number, userGroupId: number) {
    try {
      const userGroupManifests =
        await this.findAllGroupManifestByUserGroupId(userGroupId);
      const manifestToRemove = userGroupManifests.find(
        (userGroupManifest) => userGroupManifest.manifest.id == manifestId,
      );
      if (!manifestToRemove) {
        throw new NotFoundException(
          `No association between Manifest with ID ${manifestId} and group with ID ${userGroupId}`,
        );
      }
      return await this.removeManifestGroupRelation(
        manifestToRemove.manifest.id,
        userGroupId,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while removing link between manifest and group : ${error.message}`,
      );
    }
  }

  async findAllUserGroupByManifestId(manifestId: number) {
    try {
      const request = await this.linkManifestGroupRepository.find({
        where: { manifest: { id: manifestId } },
        relations: { user_group: true, manifest: true },
      });
      return request.map((linkGroup: LinkManifestGroup) => linkGroup);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while finding all User Group for Manifest with id ${manifestId}, ${error.message}`,
      );
    }
  }

  async findAllGroupManifestByUserGroupId(
    userGroupId: number,
  ): Promise<LinkManifestGroup[]> {
    try {
      return await this.linkManifestGroupRepository.find({
        where: { user_group: { id: userGroupId } },
        relations: { manifest: true, user_group: true },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while finding all Manife for Manifest with id ${userGroupId}, ${error.message}`,
      );
    }
  }

  async findAllManifestByUserId(userId: number) {
    try {
      const userGroups =
        await this.linkUserGroupService.findALlGroupsForUser(userId);

      const manifestsMap: Map<
        number,
        Manifest & { rights: string; share?: string }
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

      for (const userGroup of userGroups) {
        const groupManifests = await this.findAllGroupManifestByUserGroupId(
          userGroup.id,
        );
        for (const groupManifest of groupManifests) {
          const manifest = groupManifest.manifest;
          const currentRights = ITEM_RIGHTS_PRIORITY[groupManifest.rights] || 0;

          const existingManifest = manifestsMap.get(manifest.id);
          const personalOwnerGroup = await ownerGroupOf(
            groupManifest.manifest.idCreator,
          );

          const manifestData = {
            ...manifest,
            rights: groupManifest.rights,
            shared: Number(manifest.idCreator) !== Number(userId),
            ...(groupManifest.user_group.type === UserGroupTypes.MULTI_USER && {
              share: 'group',
            }),
            personalOwnerGroupId: personalOwnerGroup.id,
          };
          if (
            !existingManifest ||
            currentRights > ITEM_RIGHTS_PRIORITY[existingManifest.rights]
          ) {
            manifestsMap.set(manifest.id, manifestData);
          }
        }
      }

      return Array.from(manifestsMap.values());
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while finding manifest for userGroup with id ${userId}`,
        error.message,
      );
    }
  }

  async updateManifestGroupRelation(
    manifest: Manifest,
    group: UserGroup,
    rights: ManifestGroupRights,
  ) {
    try {
      const linkManifestGroupsToUpdate =
        await this.linkManifestGroupRepository.find({
          where: {
            manifest: { id: manifest.id },
            user_group: { id: group.id },
          },
        });
      let linkManifestGroup;
      if (linkManifestGroupsToUpdate.length > 0) {
        linkManifestGroup = this.linkManifestGroupRepository.create({
          ...linkManifestGroupsToUpdate[0],
          rights: rights,
        });
      } else {
        linkManifestGroup = this.linkManifestGroupRepository.create({
          manifest: manifest,
          user_group: group,
          rights: rights,
        });
      }
      return await this.linkManifestGroupRepository.upsert(linkManifestGroup, {
        conflictPaths: ['manifest', 'user_group'],
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while updating the linkManifestGroup',
        error.message,
      );
    }
  }

  async removeManifestGroupRelation(manifestId: number, groupId: number) {
    try {
      const done = await this.linkManifestGroupRepository.delete({
        manifest: { id: manifestId },
        user_group: { id: groupId },
      });
      if (done.affected != 1) throw new NotFoundException(manifestId);
      return done;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while removing the linkManifestGroup',
        error.message,
      );
    }
  }

  async getHighestRightForManifest(userId: number, manifestId: number) {
    const userPersonalGroup: UserGroup =
      await this.groupService.findUserPersonalGroup(userId);

    const userGroups: UserGroup[] =
      await this.linkUserGroupService.findALlGroupsForUser(userId);

    const allGroups = [...userGroups, userPersonalGroup];

    if (allGroups.length === 0) {
      return;
    }
    let linkEntities = [];

    for (const group of allGroups) {
      const linkGroups = await this.linkManifestGroupRepository.find({
        where: {
          user_group: { id: group.id },
          manifest: { id: manifestId },
        },
        relations: { manifest: true, user_group: true },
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
   * Removes the access of a group to a manifest on behalf of `userId`. Your own
   * personal group can always be removed; another group only by an editor
   * or admin, and never a link above the caller's rights (403). A group
   * without access to the manifest gives a 404.
   */
  async removeAccessAs(manifestId: number, groupId: number, userId: number) {
    const id = Number(manifestId);
    groupId = Number(groupId);
    const personalGroup = await this.groupService.findUserPersonalGroup(userId);
    const ownLink = personalGroup?.id === groupId;
    const callerLink = await this.getHighestRightForManifest(userId, id);
    assertCanRemoveLink(callerLink?.rights, null, ownLink);
    const link = await this.linkManifestGroupRepository.findOne({
      where: { manifest: { id }, user_group: { id: groupId } },
    });
    if (!link) {
      throw new NotFoundException(
        `No access to manifest ${id} for group ${groupId}`,
      );
    }
    assertCanRemoveLink(callerLink?.rights, link.rights, ownLink);
    return this.removeManifestGroupRelation(id, groupId);
  }

  async checkPolicies(
    action: string,
    userId: number,
    manifestId: number,
    callback: (linkEntity: LinkManifestGroup) => any,
  ) {
    try {
      const linkEntity = await this.getHighestRightForManifest(
        userId,
        manifestId,
      );

      if (!linkEntity) {
        throw new ForbiddenException(
          'User does not have access to this manifest or the manifest does not exist',
        );
      }
      switch (action) {
        case ActionType.READ:
          if (
            [
              ManifestGroupRights.READER,
              ManifestGroupRights.ADMIN,
              ManifestGroupRights.EDITOR,
            ].includes(linkEntity.rights)
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.UPDATE:
          if (
            [ManifestGroupRights.ADMIN, ManifestGroupRights.EDITOR].includes(
              linkEntity.rights,
            )
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.DELETE:
          if (linkEntity.rights === ManifestGroupRights.ADMIN) {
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

  async removeManifestFromUser(manifestId: number, userId: number) {
    try {
      const personalGroup =
        await this.groupService.findUserPersonalGroup(userId);
      return await this.removeAccessToManifest(manifestId, personalGroup.id);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }
}
