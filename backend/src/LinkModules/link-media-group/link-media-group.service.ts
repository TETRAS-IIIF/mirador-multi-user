import {
  ForbiddenException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { CreateLinkMediaGroupDto } from './dto/create-link-media-group.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { LinkMediaGroup } from './entities/link-media-group.entity';
import { Repository } from 'typeorm';
import { UserGroupService } from '../../BaseEntities/user-group/user-group.service';
import { MediaService } from '../../BaseEntities/media/media.service';
import { ITEM_RIGHTS_PRIORITY, MediaGroupRights } from '../../enum/rights';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import {
  assertCanChangeLink,
  assertCanRemoveLink,
} from '../../utils/sharing-rights';
import { CreateMediaDto } from '../../BaseEntities/media/dto/create-media.dto';
import { AddMediaToGroupDto } from './dto/addMediaToGroupDto';
import * as fs from 'fs';
import { ActionType } from '../../enum/actions';
import { mediaOrigin } from '../../enum/origins';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import { UserGroup } from '../../BaseEntities/user-group/entities/user-group.entity';
import { UserGroupTypes } from '../../enum/user-group-types';
import { Media } from '../../BaseEntities/media/entities/media.entity';
import { THUMBNAIL_FILE_NAME } from '../../utils/upload-urls';
import { inUploadFolder } from '../../utils/upload-folder';

/** Days a deleted media stays restorable before it is purged. */
export const DEFAULT_MEDIA_TRASH_DAYS = 30;

/** `MEDIA_TRASH_DAYS`, or the default when unset or invalid. */
export function mediaTrashDays(raw = process.env.MEDIA_TRASH_DAYS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_MEDIA_TRASH_DAYS;
  const days = Number(raw);
  return Number.isFinite(days) && days >= 0 ? days : DEFAULT_MEDIA_TRASH_DAYS;
}

/** How often media deleted longer ago than the trash delay are purged. */
const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Links whose media is in the trash come back with `media: null` (TypeORM
 * leaves soft-deleted rows out of joins): they are left out.
 */
const liveLinks = <T extends { media?: Media | null }>(links: T[]) =>
  links.filter((link) => link.media);

@Injectable()
export class LinkMediaGroupService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new CustomLogger();
  private purgeTimer?: ReturnType<typeof setInterval>;

  constructor(
    @InjectRepository(LinkMediaGroup)
    private readonly linkMediaGroupRepository: Repository<LinkMediaGroup>,
    private readonly groupService: UserGroupService,
    private readonly linkUserGroupService: LinkUserGroupService,
    @Inject(forwardRef(() => MediaService))
    private readonly mediaService: MediaService,
  ) {}

  async onApplicationBootstrap() {
    await this.purgeTrashSafely();
    this.purgeTimer = setInterval(
      () => void this.purgeTrashSafely(),
      PURGE_INTERVAL_MS,
    );
    this.purgeTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.purgeTimer) clearInterval(this.purgeTimer);
  }

  private async purgeTrashSafely() {
    try {
      const purged = await this.purgeTrash();
      if (purged > 0) {
        this.logger.log(`Purged ${purged} deleted media`);
      }
    } catch (error) {
      // Expected on the first start, before the migrations ran.
      this.logger.warn(`Deleted media not purged (${error.message})`);
    }
  }

  /**
   * Removes for good (row and file) the media deleted more than `days` days
   * ago. Media not in the trash are never touched.
   */
  async purgeTrash(days = mediaTrashDays()): Promise<number> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const trashed = await this.mediaService.findTrashedBefore(cutoff);
    let purged = 0;
    for (const media of trashed) {
      try {
        await this.removeMedia(media.id);
        purged += 1;
      } catch (error) {
        this.logger.warn(`Media ${media.id} not purged (${error.message})`);
      }
    }
    return purged;
  }

  /**
   * Deletes a media: it goes to the trash, leaves every list and search, and
   * its file stays on disk (its URL keeps working) until it is purged.
   */
  async trashMedia(mediaId: number) {
    await this.mediaService.softRemove(Number(mediaId));
    return {
      status: HttpStatus.OK,
      message: 'Media deleted; it can be restored until it is purged',
    };
  }

  /** Takes a media out of the trash, as it was. */
  async restoreMedia(mediaId: number) {
    const id = Number(mediaId);
    const media = await this.mediaService.findOne(id, { withDeleted: true });
    if (!media) throw new NotFoundException(`Media ${id} not found`);
    if (media.deletedAt) await this.mediaService.restore(id);
    return this.mediaService.findOne(id);
  }

  async create(createLinkMediaGroupDto: CreateLinkMediaGroupDto) {
    try {
      const linkMediaGroup: LinkMediaGroup =
        this.linkMediaGroupRepository.create({ ...createLinkMediaGroupDto });
      return await this.linkMediaGroupRepository.upsert(linkMediaGroup, {
        conflictPaths: ['rights', 'media', 'user_group'],
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating the linkMediaGroup',
        error,
      );
    }
  }

  async createMedia(mediaDto: CreateMediaDto) {
    try {
      const { user_group } = mediaDto;
      const media = await this.mediaService.create(mediaDto);
      await this.addMediaToGroup({
        userGroupId: user_group.id,
        mediasId: [media.id],
        rights: MediaGroupRights.ADMIN,
      });
      const toReturn = await this.getMediaRightsForUser(
        user_group.id,
        media.id,
      );
      return toReturn;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating the media',
        error,
      );
    }
  }

  async addMediaToGroup(dto: AddMediaToGroupDto) {
    const { mediasId, userGroupId } = dto;
    try {
      const mediasForGroup = [];
      const group = await this.groupService.findUserGroupById(userGroupId);
      if (!group) {
        throw new NotFoundException(`Group with id ${userGroupId} not found`);
      }
      for (const mediaId of mediasId) {
        const media = await this.mediaService.findOne(mediaId);
        if (!media) {
          throw new NotFoundException(`Media with id ${mediaId} not found`);
        }

        await this.create({
          rights: dto.rights ? dto.rights : MediaGroupRights.READER,
          user_group: group,
          media: media,
        });
        const groupsForMedia = await this.getAllMediaGroup(mediaId);
        mediasForGroup.push(groupsForMedia);
      }
      return mediasForGroup;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while adding media to Group',
        error,
      );
    }
  }

  async getMediaRightsForUser(userGroupId: number, mediaId: number) {
    try {
      const media = await this.findAllMediaGroupByUserGroupId(userGroupId);
      return media.find((linkMediaGroup) => linkMediaGroup.media.id == mediaId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while getting media rights for user',
        error,
      );
    }
  }

  async getAllMediaGroup(mediaId: number) {
    try {
      const toReturn = await this.findAllUserGroupByMediaId(mediaId);
      return toReturn;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while getting all group for media : ${mediaId}`,
        error,
      );
    }
  }

  async getAllMediasForUser(userId: number) {
    try {
      const usersGroups =
        await this.linkUserGroupService.findALlGroupsForUser(userId);
      const mediasMap: Map<number, Media & { rights: string; share?: string }> =
        new Map();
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

      for (const userGroup of usersGroups) {
        const linkMediaGroups: LinkMediaGroup[] =
          await this.findAllMediaByUserGroupId(userGroup.id);
        for (const linkMediaGroup of linkMediaGroups) {
          const media = linkMediaGroup.media;
          const mediaId = media.id;
          const currentRights = ITEM_RIGHTS_PRIORITY[linkMediaGroup.rights];
          const existingMedia = mediasMap.get(mediaId);
          const personalOwnerGroup = await ownerGroupOf(media.idCreator);
          const mediaData = {
            ...media,
            rights: linkMediaGroup.rights,
            shared: Number(media.idCreator) !== Number(userId),
            ...(linkMediaGroup.user_group.type ===
              UserGroupTypes.MULTI_USER && { share: 'group' }),
            personalOwnerGroupId: personalOwnerGroup.id,
          };

          if (
            !existingMedia ||
            currentRights > ITEM_RIGHTS_PRIORITY[existingMedia.rights]
          ) {
            mediasMap.set(mediaId, mediaData);
          }
        }
      }
      return Array.from(mediasMap.values());
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while getting all medias for user',
        error,
      );
    }
  }

  async removeMedia(mediaId: number) {
    try {
      const mediaToRemove = await this.mediaService.findOne(mediaId, {
        withDeleted: true,
      });
      if (!mediaToRemove) {
        throw new HttpException('Media not found', HttpStatus.NOT_FOUND);
      }

      const byHash = (hash: string, ...rest: string[]) =>
        inUploadFolder(hash, ...rest);
      const safeUnlink = (p: string) => fs.existsSync(p) && fs.unlinkSync(p);
      const removeDirIfEmpty = (dir: string) => {
        if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0)
          fs.rmdirSync(dir);
      };

      const removeThumbnailAndMaybeDir = (hash: string) => {
        const thumb = byHash(hash, THUMBNAIL_FILE_NAME);
        safeUnlink(thumb);
        removeDirIfEmpty(byHash(hash));
      };

      if (mediaToRemove.origin === mediaOrigin.UPLOAD) {
        const { hash, path } = mediaToRemove;
        const filePath = byHash(hash, path);
        const thumbPath = byHash(hash, THUMBNAIL_FILE_NAME);

        safeUnlink(filePath);
        safeUnlink(thumbPath);
        removeDirIfEmpty(byHash(hash));
      } else if (
        mediaToRemove.origin === mediaOrigin.LINK &&
        mediaToRemove.hash
      ) {
        removeThumbnailAndMaybeDir(mediaToRemove.hash);
      }

      await this.mediaService.remove(mediaId);
      return {
        status: HttpStatus.OK,
        message: 'File and associated records deleted successfully',
      };
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new HttpException(
        `An error occurred while removing media with id: ${mediaId}: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  async updateMedia(updateGroupMediaDto) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { rights, ...mediaUpdateData } = updateGroupMediaDto;

      return await this.mediaService.update(
        updateGroupMediaDto.id,
        mediaUpdateData,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new HttpException(
        `An error occurred while updating media with id: ${updateGroupMediaDto.id}: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  async removeAccessToMedia(mediaId: number, userGroupId: number) {
    try {
      const userGroupMedias = await this.findAllMediaByUserGroupId(userGroupId);
      const linkMediaGroupToRemove = userGroupMedias.find(
        (userGroupMedia) => userGroupMedia.media.id == mediaId,
      );
      if (!linkMediaGroupToRemove) {
        throw new NotFoundException(
          `No association between Media with ID ${mediaId} and group with ID ${userGroupId}`,
        );
      }
      return await this.removeMediaGroupRelation(
        linkMediaGroupToRemove.media.id,
        userGroupId,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while removing link between media and group : ${error.message}`,
      );
    }
  }

  async findAllMediaByUserGroupId(id: number) {
    try {
      const request = await this.linkMediaGroupRepository.find({
        where: { user_group: { id } },
        relations: { user_group: true },
      });
      return liveLinks(request).map((linkGroup: LinkMediaGroup) => ({
        ...linkGroup,
      }));
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while finding all Project for this Group id : ${id}`,
        error,
      );
    }
  }

  async findAllUserGroupByMediaId(mediaId: number) {
    try {
      const request = await this.linkMediaGroupRepository.find({
        where: { media: { id: mediaId } },
        relations: { user_group: true, media: true },
      });
      return liveLinks(request).map((linkGroup: LinkMediaGroup) => linkGroup);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while finding all Group for this media id : ${mediaId}`,
        error,
      );
    }
  }

  async findAllMediaGroupByUserGroupId(userGroupId: number) {
    try {
      return liveLinks(
        await this.linkMediaGroupRepository.find({
          where: { user_group: { id: userGroupId } },
          relations: { media: true },
        }),
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred whild finding all MediaGroup for this userGroup : ${userGroupId}`,
        error,
      );
    }
  }

  async updateMediaGroupRelation(
    mediaId: number,
    groupToUpdateId: number,
    rightsToAssign: MediaGroupRights,
    requestUserId: number,
  ) {
    try {
      const userRightOnMedia = await this.getHighestRightForMedia(
        requestUserId,
        mediaId,
      );
      const linkMediaGroupToUpdate =
        await this.linkMediaGroupRepository.findOne({
          where: {
            media: { id: mediaId },
            user_group: { id: groupToUpdateId },
          },
        });
      if (!linkMediaGroupToUpdate) {
        throw new NotFoundException('no matching LinkMediaGroup found');
      }
      assertCanChangeLink(
        userRightOnMedia?.rights,
        linkMediaGroupToUpdate.rights,
        rightsToAssign,
      );

      linkMediaGroupToUpdate.rights = rightsToAssign;

      return await this.linkMediaGroupRepository.save(linkMediaGroupToUpdate);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while updating the linkMediaGroup',
        error,
      );
    }
  }

  async removeMediaGroupRelation(mediaId: number, groupId: number) {
    try {
      const done = await this.linkMediaGroupRepository.delete({
        media: { id: mediaId },
        user_group: { id: groupId },
      });
      if (done.affected != 1) throw new NotFoundException(mediaId);
      return done;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while removing the linkMediaGroup',
        error,
      );
    }
  }

  /**
   * The caller's highest link to a media, null without one. A media in the
   * trash has no link, except with `withDeleted` (to restore it).
   */
  async getHighestRightForMedia(
    userId: number,
    mediaId: number,
    { withDeleted = false } = {},
  ) {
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
      const linkGroups = await this.linkMediaGroupRepository.find({
        where: {
          user_group: { id: group.id },
          media: { id: mediaId },
        },
        relations: { media: true, user_group: true },
        withDeleted,
      });

      linkEntities = linkEntities.concat(liveLinks(linkGroups));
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
   * Removes the access of a group to a media on behalf of `userId`. Your own
   * personal group can always be removed; another group only by an editor
   * or admin, and never a link above the caller's rights (403). A group
   * without access to the media gives a 404.
   */
  async removeAccessAs(mediaId: number, groupId: number, userId: number) {
    const id = Number(mediaId);
    groupId = Number(groupId);
    const personalGroup = await this.groupService.findUserPersonalGroup(userId);
    const ownLink = personalGroup?.id === groupId;
    const callerLink = await this.getHighestRightForMedia(userId, id);
    assertCanRemoveLink(callerLink?.rights, null, ownLink);
    const link = await this.linkMediaGroupRepository.findOne({
      where: { media: { id }, user_group: { id: groupId } },
    });
    if (!link) {
      throw new NotFoundException(
        `No access to media ${id} for group ${groupId}`,
      );
    }
    assertCanRemoveLink(callerLink?.rights, link.rights, ownLink);
    return this.removeMediaGroupRelation(id, groupId);
  }

  async checkPolicies(
    action: string,
    userId: number,
    mediaId: number,
    callback: (linkEntity: LinkMediaGroup) => any,
    { withDeleted = false } = {},
  ) {
    try {
      const linkEntity = await this.getHighestRightForMedia(userId, mediaId, {
        withDeleted,
      });

      if (!linkEntity) {
        throw new ForbiddenException(
          'User does not have access to this media or the media does not exist',
        );
      }
      switch (action) {
        case ActionType.READ:
          if (
            [
              MediaGroupRights.READER,
              MediaGroupRights.ADMIN,
              MediaGroupRights.EDITOR,
            ].includes(linkEntity.rights)
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.UPDATE:
          if (
            [MediaGroupRights.ADMIN, MediaGroupRights.EDITOR].includes(
              linkEntity.rights,
            )
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.DELETE:
          if (linkEntity.rights === MediaGroupRights.ADMIN) {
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

  async removeMediaFromUser(mediaId: number, userId: number) {
    try {
      const personalGroup =
        await this.groupService.findUserPersonalGroup(userId);
      return await this.removeAccessToMedia(mediaId, personalGroup.id);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }
}
