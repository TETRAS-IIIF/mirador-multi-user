import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  SetMetadata,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { LinkMediaGroupService } from './link-media-group.service';
import { AuthGuard } from '../../auth/auth.guard';
import { diskStorage } from 'multer';
import { generateRandomHash } from '../../utils/hashGenerator';
import { SharpPipeInterceptor } from '../../utils/Custom_pipes/sharp.pipe';
import { PlansService } from '../../plans/plans.service';
import { UploadFileInterceptor } from '../../utils/Custom_pipes/upload-file.interceptor';
import { mediaOrigin } from '../../enum/origins';
import { MediaLinkInterceptor } from '../../utils/Custom_pipes/media-link.pipe';
import { UpdateMediaDto } from '../../BaseEntities/media/dto/update-media.dto';
import { UpdateMediaGroupRelationDto } from './dto/updateMediaGroupRelationDto';
import { AddMediaToGroupDto } from './dto/addMediaToGroupDto';
import * as fs from 'fs';
import { ActionType } from '../../enum/actions';
import { ApiBearerAuth, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { LinkMediaGroup } from './entities/link-media-group.entity';
import { Media } from '../../BaseEntities/media/entities/media.entity';
import { uploadDir } from '../../utils/upload-urls';
import { fileFilterMedia } from '../../BaseEntities/media/utils/fileFilterMedia';
import { MediaGroupRights, User_UserGroupRights } from '../../enum/rights';
import { assertCanShare } from '../../utils/sharing-rights';
import {
  MediaReuploadInterceptor,
  ReuploadTarget,
} from './media-reupload.interceptor';
import { assertGroupRight } from '../../utils/group-rights';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import { UserGroup } from '../../BaseEntities/user-group/entities/user-group.entity';
import { LinkMediaDto, UploadMediaDto } from './dto/link-media.dto';
import { parseUploadTags } from '../../BaseEntities/media/utils/mediaTags';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

import { ListQueryDto } from '../../utils/paged-list/list-query.dto';
import { pageList } from '../../utils/paged-list/paged-list';

@ApiBearerAuth()
@ApiTokenAccess()
@Controller('link-media-group')
export class LinkMediaGroupController {
  constructor(
    private readonly linkMediaGroupService: LinkMediaGroupService,
    private readonly linkUserGroupService: LinkUserGroupService,
    private readonly plans: PlansService,
  ) {}

  /**
   * The group a new media goes to: the one in the body if the caller is an
   * editor or admin of it, else the caller's personal group. Throws a 403
   * when the caller cannot add to the requested group.
   */
  private async targetGroupForNewMedia(
    userId: number,
    requested: unknown,
  ): Promise<UserGroup> {
    let group = requested;
    if (typeof group === 'string') {
      try {
        group = JSON.parse(group);
      } catch {
        throw new BadRequestException('user_group must be valid JSON.');
      }
    }
    const groupId = Number((group as { id?: unknown } | null)?.id);
    if (!group || !groupId) {
      return this.linkUserGroupService.findUserPersonalGroup(userId);
    }
    const link = await assertGroupRight(
      this.linkUserGroupService,
      userId,
      groupId,
      User_UserGroupRights.EDITOR,
    );
    // Everyone in the group will see the media.
    await this.plans.assertCanReach(userId, { groupId });
    return link.user_group;
  }

  /** Drops the folder a refused request already wrote (file, thumbnail). */
  private removeUploadFolder(hash?: string) {
    if (hash && /^[A-Za-z0-9]+$/.test(hash)) {
      fs.rmSync(uploadDir(hash), { recursive: true, force: true });
    }
  }

  @ApiOperation({ summary: 'Upload a media' })
  @UseGuards(AuthGuard)
  @Post('/media/upload')
  @UseInterceptors(
    UploadFileInterceptor('file', {
      storage: diskStorage({
        destination: (req, file, callback) => {
          const hash = generateRandomHash();
          const uploadPath = uploadDir(hash);
          fs.mkdirSync(uploadPath, { recursive: true });
          (req as any).generatedHash = hash;
          callback(null, uploadPath);
        },
        filename: (req, file, cb) => {
          const fileName = file.originalname.replace(/\//g, '');
          cb(null, fileName);
        },
      }),
      fileFilter: fileFilterMedia,
    }),
    SharpPipeInterceptor,
  )
  async uploadSingleFile(
    @UploadedFile() file,
    @Body() uploadMediaDto: UploadMediaDto,
    @Req() req,
  ) {
    if (!file) {
      throw new BadRequestException('No file uploaded.');
    }
    let userGroup: UserGroup;
    let tags: string[] | null;
    try {
      tags = parseUploadTags(uploadMediaDto.tags);
      userGroup = await this.targetGroupForNewMedia(
        req.user.sub,
        uploadMediaDto.user_group,
      );
    } catch (error) {
      this.removeUploadFolder(req.generatedHash);
      throw error;
    }
    // TODO TRAD 'your media description'
    // Fields are picked: an `id` in the body must not overwrite a media.
    const mediaToCreate = {
      idCreator: req.user.sub,
      title: file.originalname,
      description: uploadMediaDto.description
        ? uploadMediaDto.description
        : 'your media description',
      user_group: userGroup,
      path: `${file.filename}`,
      hash: req.generatedHash,
      origin: mediaOrigin.UPLOAD,
      mediaTypes: req.fileType,
      ...(tags ? { tags } : {}),
    };
    return await this.linkMediaGroupService.createMedia(mediaToCreate);
  }

  @ApiOperation({
    summary: 'Replace the file of an uploaded media',
    description:
      'Multipart form: `mediaId` first, then `file`. Needs admin or editor rights on the media. The file keeps its URL.',
  })
  @UseGuards(AuthGuard)
  @Post('/media/reupload')
  @UseInterceptors(MediaReuploadInterceptor, SharpPipeInterceptor)
  @HttpCode(201)
  async reuploadFile(@UploadedFile() file, @Req() req) {
    const target: ReuploadTarget = req.reuploadTarget;
    await fs.promises.rename(file.path, target.file);
    return;
  }

  @ApiOperation({ summary: 'Create a media with an url' })
  @UseGuards(AuthGuard)
  @Post('/media/link')
  @UseInterceptors(MediaLinkInterceptor)
  @HttpCode(201)
  async linkMedia(@Body() createMediaDto: LinkMediaDto, @Req() req) {
    let userGroup: UserGroup;
    try {
      userGroup = await this.targetGroupForNewMedia(
        req.user.sub,
        createMediaDto.user_group,
      );
    } catch (error) {
      this.removeUploadFolder(req.generatedHash);
      throw error;
    }
    // Fields are picked: an `id` in the body must not overwrite a media.
    const mediaToCreate = {
      idCreator: req.user.sub,
      title: `${req.body.url}`,
      description: 'your media description',
      user_group: userGroup,
      url: `${req.body.url}`,
      origin: mediaOrigin.LINK,
      mediaTypes: req.mediaTypes,
      hash: req.generatedHash,
    };
    return await this.linkMediaGroupService.createMedia(mediaToCreate);
  }

  @ApiOperation({ summary: 'Get all media for a specific group' })
  @ApiOkResponse({
    description: 'The medias user have access and his rights on them',
    type: LinkMediaGroup,
    isArray: true,
  })
  @UseGuards(AuthGuard)
  @Get('/medias')
  async getUserMedias(@Req() request, @Query() query?: ListQueryDto) {
    return pageList(
      await this.linkMediaGroupService.getAllMediasForUser(request.user.sub),
      query,
    );
  }

  @ApiOperation({ summary: 'Get all group that can access a specific media' })
  @UseGuards(AuthGuard)
  @Get('/media/:mediaId')
  async getMediaById(@Param('mediaId') mediaId: number, @Req() request) {
    const link = await this.linkMediaGroupService.getHighestRightForMedia(
      request.user.sub,
      mediaId,
    );
    if (!link) {
      throw new ForbiddenException('You do not have access to this media.');
    }
    return this.linkMediaGroupService.getAllMediaGroup(mediaId);
  }

  @ApiOperation({
    summary: 'Delete a media',
    description:
      'The media goes to the trash: hidden everywhere, its file kept, restorable until it is purged after MEDIA_TRASH_DAYS days.',
  })
  @SetMetadata('action', ActionType.DELETE)
  @UseGuards(AuthGuard)
  @Delete('/media/:mediaId')
  async deleteMedia(@Param('mediaId') mediaId: number, @Req() request) {
    return await this.linkMediaGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      mediaId,
      async () => {
        return this.linkMediaGroupService.trashMedia(mediaId);
      },
    );
  }

  @ApiOperation({
    summary: 'Undo the deletion of a media (until it is purged)',
    description: 'Same rights as deleting it: admin of the media.',
  })
  @UseGuards(AuthGuard)
  @Post('/media/:mediaId/restore')
  @HttpCode(200)
  async restoreMedia(@Param('mediaId') mediaId: number, @Req() request) {
    return await this.linkMediaGroupService.checkPolicies(
      ActionType.DELETE,
      request.user.sub,
      mediaId,
      async () => this.linkMediaGroupService.restoreMedia(mediaId),
      { withDeleted: true },
    );
  }

  @ApiOperation({ summary: 'Update a media' })
  @ApiOkResponse({
    description: 'The media updated',
    type: Media,
    isArray: false,
  })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Patch('/media')
  async updateMedia(
    @Body() updateGroupMediaDto: UpdateMediaDto,
    @Req() request,
  ) {
    return await this.linkMediaGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      updateGroupMediaDto.id,
      async () => {
        return this.linkMediaGroupService.updateMedia(updateGroupMediaDto);
      },
    );
  }

  @ApiOperation({ summary: 'update media and group relation' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @HttpCode(204)
  @Patch('/relation')
  async updateMediaGroupRelation(
    @Body() updateMediaGroupRelationDto: UpdateMediaGroupRelationDto,
    @Req() request,
  ) {
    const { mediaId, userGroupId, rights } = updateMediaGroupRelationDto;
    // Checks the caller's rights against the link being changed (403).
    return this.linkMediaGroupService.updateMediaGroupRelation(
      mediaId,
      userGroupId,
      rights,
      request.user.sub,
    );
  }

  @ApiOperation({ summary: 'Grant access to media' })
  @ApiOkResponse({
    description: 'The media updated',
    type: Media,
    isArray: true,
  })
  @UseGuards(AuthGuard)
  @Post('/media/add')
  async addMediaToGroup(
    @Body() addMediaToGroupDto: AddMediaToGroupDto,
    @Req() request,
  ) {
    let rights: MediaGroupRights | undefined;
    for (const mediaId of addMediaToGroupDto.mediasId) {
      const link = await this.linkMediaGroupService.getHighestRightForMedia(
        request.user.sub,
        mediaId,
      );
      rights = assertCanShare(
        link?.rights,
        addMediaToGroupDto.rights,
        MediaGroupRights.READER,
      );
      await this.plans.assertCanShare('media', mediaId, {
        groupId: addMediaToGroupDto.userGroupId,
      });
    }
    return this.linkMediaGroupService.addMediaToGroup({
      ...addMediaToGroupDto,
      rights,
    });
  }

  @ApiOperation({ summary: 'Remove access to a media' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Delete('/media/:mediaId/:groupId')
  async deleteMediaById(
    @Param('mediaId') mediaId: number,
    @Param('groupId') groupId: number,
    @Req() request,
  ) {
    // Checks the caller's rights against the link being removed (403).
    return this.linkMediaGroupService.removeAccessAs(
      mediaId,
      groupId,
      request.user.sub,
    );
  }

  @ApiOperation({ summary: "Remove a media from user's list" })
  @UseGuards(AuthGuard)
  @Delete('/remove-media/:mediaId')
  async removeMediaFromUser(@Param('mediaId') mediaId: number, @Req() request) {
    return await this.linkMediaGroupService.removeMediaFromUser(
      mediaId,
      request.user.sub,
    );
  }
}
