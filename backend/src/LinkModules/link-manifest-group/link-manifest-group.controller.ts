import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  InternalServerErrorException,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  SetMetadata,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  HttpException,
} from '@nestjs/common';
import { LinkManifestGroupService } from './link-manifest-group.service';
import { AuthGuard } from '../../auth/auth.guard';
import { UploadFileInterceptor } from '../../utils/Custom_pipes/upload-file.interceptor';
import { diskStorage } from 'multer';
import { generateRandomHash } from '../../utils/hashGenerator';
import * as fs from 'fs';
import * as path from 'path';
import { ManifestGroupRights } from '../../enum/rights';
import { manifestOrigin } from '../../enum/origins';
import {
  CreationMedia,
  MediaInterceptor,
  resolveCanvasMedia,
} from '../../utils/Custom_pipes/manifest-creation.pipe';
import { ResolveCanvasMediaDto } from './dto/ResolveCanvasMediaDto';
import { manifestCreationDto } from './dto/manifestCreationDto';
import { UpdateManifestDto } from '../../BaseEntities/manifest/dto/update-manifest.dto';
import { UpdateManifestGroupRelation } from './dto/update-manifest-group-Relation';
import { AddManifestToGroupDto } from './dto/add-manifest-to-group.dto';
import { ActionType } from '../../enum/actions';
import { CreateGroupManifestDto } from './dto/create-group-manifest.dto';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import { CreateLinkGroupManifestDto } from './dto/CreateLinkGroupManifestDto';
import { LinkManifestGroup } from './entities/link-manifest-group.entity';
import { Manifest } from '../../BaseEntities/manifest/entities/manifest.entity';
import { UpdateManifestJsonDto } from './dto/UpdateManifestJsonDto';
import { fileFilterManifest } from './utils/fileFilterManifest';
import { serializeToValidUrl } from '../../utils/serializeToValideUrl';
import { uploadDir } from '../../utils/upload-urls';
import { UPLOAD_FOLDER } from '../../utils/constants';
import { assertCanShare } from '../../utils/sharing-rights';
import { inUploadFolder } from '../../utils/upload-folder';
import { isAssistantRequest } from '../../BaseEntities/annotation/annotation.utils';
import { ValidateManifestDto } from './dto/ValidateManifestDto';
import { validateManifest } from '../../utils/iiif-validation/manifest-validator';
import {
  checkManifestBeforeSave,
  checkManifestFileBeforeSave,
} from '../../utils/iiif-validation/manifest-validation-mode';
import { PlansService } from '../../plans/plans.service';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

import { ListQueryDto } from '../../utils/paged-list/list-query.dto';
import { pageList } from '../../utils/paged-list/paged-list';

@ApiBearerAuth()
@ApiTokenAccess()
@Controller('link-manifest-group')
export class LinkManifestGroupController {
  private readonly logger = new Logger(LinkManifestGroupController.name);

  constructor(
    private readonly linkManifestGroupService: LinkManifestGroupService,
    private readonly plans: PlansService,
  ) {}

  @ApiOperation({ summary: 'Get All manifest a specific group can access' })
  @ApiOkResponse({
    description: "The manifests and the user's right on it",
    type: LinkManifestGroup,
    isArray: true,
  })
  @UseGuards(AuthGuard)
  @Get('/manifests')
  async getManifestByUserId(@Req() request, @Query() query?: ListQueryDto) {
    return pageList(
      await this.linkManifestGroupService.findAllManifestByUserId(
        request.user.sub,
      ),
      query,
    );
  }

  @ApiOperation({ summary: 'upload a manifest' })
  @ApiOkResponse({
    description: "The manifest and the user's right on it",
    type: LinkManifestGroup,
    isArray: false,
  })
  @ApiBody({ type: CreateGroupManifestDto })
  @UseGuards(AuthGuard)
  @Post('/manifest/upload')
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
      fileFilter: fileFilterManifest,
    }),
  )
  async uploadManifest(
    @Body() createGroupManifestDto: CreateGroupManifestDto,
    @Req() req,
    @UploadedFile() file,
  ) {
    // IIIF check (MANIFEST_VALIDATION): in reject mode an invalid file is
    // removed, with the new folder made for it, and refused.
    const hash: string = (req as any).generatedHash;
    let validation: ReturnType<typeof checkManifestFileBeforeSave>;
    try {
      validation = checkManifestFileBeforeSave(() =>
        fs.readFileSync(inUploadFolder(hash, file.filename), 'utf-8'),
      );
    } catch (error) {
      fs.rmSync(inUploadFolder(hash), { recursive: true, force: true });
      throw error;
    }
    const manifestToCreate = {
      rights: ManifestGroupRights.ADMIN,
      origin: manifestOrigin.UPLOAD,
      path: `${file.filename}`,
      hash: `${(req as any).generatedHash}`,
      description: createGroupManifestDto.description
        ? createGroupManifestDto.description
        : 'your manifest description',
      title: file.originalname,
      idCreator: req.user.sub,
    };
    const created =
      await this.linkManifestGroupService.createManifest(manifestToCreate);
    return validation ? { ...created, validation } : created;
  }

  @ApiOperation({ summary: 'Create a manifest with a link a manifest' })
  @ApiOkResponse({
    description: "The manifest and the user's right on it",
    type: LinkManifestGroup,
    isArray: false,
  })
  @ApiBody({ type: CreateGroupManifestDto })
  @UseGuards(AuthGuard)
  @Post('/manifest/link')
  linkManifest(@Body() createLinkDto: CreateLinkGroupManifestDto, @Req() req) {
    // Picked fields: a linked manifest has no folder in MMU, so `hash` and
    // the other stored fields are never taken from the body.
    const { url, path: linkPath, title, rights } = createLinkDto;
    const manifestToCreate = {
      url,
      path: linkPath,
      title,
      rights,
      idCreator: req.user.sub,
      description: 'your manifest description',
      origin: manifestOrigin.LINK,
    };
    return this.linkManifestGroupService.createManifest(manifestToCreate);
  }

  @ApiOperation({ summary: 'Create a manifest with a json' })
  @ApiOkResponse({
    description: "The manifest and the user's right on it",
    type: LinkManifestGroup,
    isArray: false,
  })
  @ApiBody({ type: manifestCreationDto })
  @UseGuards(AuthGuard)
  @Post('/manifest/creation')
  @UseInterceptors(MediaInterceptor)
  async createManifest(
    @Body() createManifestDto: manifestCreationDto,
    @Req() req,
  ) {
    const label = createManifestDto.title;
    if (!label) {
      throw new BadRequestException('Manifest title is required');
    }
    const serializeLabel = serializeToValidUrl(label);

    // Set by MediaInterceptor (a new random folder); the body's hash is
    // ignored.
    const hash: string | undefined = req.generatedManifestHash;
    const root = path.resolve(UPLOAD_FOLDER);
    const uploadPath = path.resolve(root, hash ?? '');
    const filePath = path.resolve(uploadPath, `${serializeLabel}.json`);
    if (
      !hash ||
      path.dirname(uploadPath) !== root ||
      path.dirname(filePath) !== uploadPath
    ) {
      throw new BadRequestException('Invalid manifest location.');
    }
    // IIIF check of the built manifest (MANIFEST_VALIDATION), before any
    // file is written.
    const validation = checkManifestBeforeSave(
      createManifestDto.processedManifest,
    );
    fs.mkdirSync(uploadPath, { recursive: true });

    try {
      const manifestJson = JSON.stringify(createManifestDto.processedManifest);
      await fs.promises.writeFile(filePath, manifestJson);

      const manifestToCreate = {
        title: label,
        description: 'your manifest description',
        hash: hash,
        path: `${serializeLabel}.json`,
        idCreator: req.user.sub,
        rights: ManifestGroupRights.ADMIN,
        origin: manifestOrigin.CREATE,
        thumbnailUrl: createManifestDto.manifestThumbnail,
      };

      const created =
        await this.linkManifestGroupService.createManifest(manifestToCreate);
      return validation ? { ...created, validation } : created;
    } catch (error) {
      console.error(`Error occurred while creating manifest: ${error.message}`);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred: ${error.message}`,
      );
    }
  }

  @ApiOperation({
    summary: 'Build a manifest as the creation would, without saving it',
    description:
      'Same body as POST /manifest/creation. Returns { manifest, validation }: the IIIF JSON the creation would write (its ids point to a folder that is never created) and its IIIF check. Nothing is stored.',
  })
  @ApiBody({ type: manifestCreationDto })
  @UseGuards(AuthGuard)
  @Post('/manifest/creation/preview')
  @HttpCode(200)
  @UseInterceptors(MediaInterceptor)
  previewManifestCreation(@Body() createManifestDto: manifestCreationDto) {
    const manifest = createManifestDto.processedManifest;
    return { manifest, validation: validateManifest(manifest) };
  }

  @ApiOperation({
    summary: 'Check a IIIF manifest without saving it',
    description:
      'Returns { valid, version, issues }: each issue has a severity (error or warning), a stable code, a JSON Pointer path and an English message. Nothing is stored.',
  })
  @UseGuards(AuthGuard)
  @Post('/manifest/validate')
  @HttpCode(200)
  validateManifest(@Body() validateManifestDto: ValidateManifestDto) {
    return validateManifest(validateManifestDto.json);
  }

  /**
   * Runs `callback` when the user has `action` on the manifest; a 403
   * otherwise.
   */
  private async withRight<T>(
    action: ActionType,
    userId: number,
    manifestId: number,
    callback: () => Promise<T>,
  ): Promise<T> {
    let allowed = false;
    let result: T;
    await this.linkManifestGroupService.checkPolicies(
      action,
      userId,
      manifestId,
      async () => {
        allowed = true;
        result = await callback();
      },
    );
    if (!allowed) {
      throw new ForbiddenException(
        'You do not have the rights needed on this manifest.',
      );
    }
    return result!;
  }

  @ApiOperation({ summary: 'updateManifest' })
  @UseGuards(AuthGuard)
  @Patch('/manifest/updateJson')
  async UpdateManifest(
    @Body() updateManifestJsonDto: UpdateManifestJsonDto,
    @Req() request,
  ) {
    const manifestId = Number(
      updateManifestJsonDto.manifestId ?? updateManifestJsonDto.id,
    );
    if (!Number.isInteger(manifestId) || manifestId <= 0) {
      throw new BadRequestException('manifestId is required.');
    }
    const userId = request.user.sub;
    const result = await this.withRight(
      ActionType.UPDATE,
      userId,
      manifestId,
      () =>
        this.linkManifestGroupService.updateManifestJson(
          manifestId,
          updateManifestJsonDto.json,
        ),
    );
    if (isAssistantRequest(request)) {
      this.logger.log(
        `Assistant replaced the JSON of manifest ${manifestId}, approved by user ${userId}`,
      );
    }
    return result;
  }

  @ApiOperation({
    summary:
      'Type, size and painting body of media to put on canvases of a manifest stored in MMU (canvas editor); nothing is saved',
  })
  @UseGuards(AuthGuard)
  @Post('/manifest/:manifestId/canvas-media')
  @HttpCode(200)
  async resolveCanvasMedia(
    @Param('manifestId') manifestId: string,
    @Body() dto: ResolveCanvasMediaDto,
    @Req() request,
  ) {
    const id = Number(manifestId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new BadRequestException('manifestId is required.');
    }
    const media = canvasMediaFromBody(dto.media);
    return this.withRight(ActionType.UPDATE, request.user.sub, id, () =>
      resolveCanvasMedia(media),
    );
  }

  @ApiOperation({
    summary: 'Get all group that can access a manifest with his Id',
  })
  @UseGuards(AuthGuard)
  @Get('/manifest/:manifestId')
  async getManifestById(
    @Param('manifestId') manifestId: number,
    @Req() request,
  ) {
    return this.withRight(
      ActionType.READ,
      request.user.sub,
      Number(manifestId),
      () => this.linkManifestGroupService.getAllManifestsGroup(manifestId),
    );
  }

  @SetMetadata('action', ActionType.DELETE)
  @UseGuards(AuthGuard)
  @Delete('/manifest/:manifestId')
  async deleteManifest(
    @Param('manifestId') manifestId: number,
    @Req() request,
  ) {
    return await this.linkManifestGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      manifestId,
      async () => {
        return this.linkManifestGroupService.removeManifest(manifestId);
      },
    );
  }

  @ApiOperation({ summary: 'Update a manifest object' })
  @ApiOkResponse({
    description: 'The manifest updated',
    type: Manifest,
    isArray: false,
  })
  @ApiBody({ type: UpdateManifestDto })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Patch('manifest')
  async updateManifest(
    @Body() updateManifestDto: UpdateManifestDto,
    @Req() request,
  ) {
    return await this.linkManifestGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      updateManifestDto.id,
      async () => {
        return this.linkManifestGroupService.updateManifest(updateManifestDto);
      },
    );
  }

  @ApiOperation({
    summary: 'Update the relation between a manifest and a group',
  })
  @ApiBody({ type: UpdateManifestGroupRelation })
  @SetMetadata('action', ActionType.UPDATE)
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @Patch('/relation')
  async updateManifestGroupRelation(
    @Body() updateManifestGroupRelation: UpdateManifestGroupRelation,
    @Req() request,
  ) {
    const { manifestId, userGroupId, rights } = updateManifestGroupRelation;
    // Checks the caller's rights against the link being changed (403).
    return this.linkManifestGroupService.updateAccessToManifest(
      { manifestId, userGroupId, rights },
      request.user.sub,
    );
  }

  @ApiOperation({ summary: 'Grant access to a manifest' })
  @ApiOkResponse({
    description: 'The manifests and the users rights on them',
    type: LinkManifestGroup,
    isArray: true,
  })
  @ApiBody({ type: AddManifestToGroupDto })
  @UseGuards(AuthGuard)
  @Post('/manifest/add')
  async addManifestToGroup(
    @Body() addManifestToGroup: AddManifestToGroupDto,
    @Req() request,
  ) {
    const link = await this.linkManifestGroupService.getHighestRightForManifest(
      request.user.sub,
      addManifestToGroup.manifestId,
    );
    const rights = assertCanShare(
      link?.rights,
      addManifestToGroup.rights,
      ManifestGroupRights.READER,
    );
    await this.plans.assertCanShare('manifest', addManifestToGroup.manifestId, {
      groupId: addManifestToGroup.userGroupId,
    });
    return this.linkManifestGroupService.addManifestToGroup({
      ...addManifestToGroup,
      rights,
    });
  }

  @ApiOperation({ summary: 'remove access to a manifest' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Delete('/manifest/:manifestId/:groupId')
  async removeManifestGroupLink(
    @Param('manifestId') manifestId: number,
    @Param('groupId') groupId: number,
    @Req() request,
  ) {
    // Checks the caller's rights against the link being removed (403).
    return this.linkManifestGroupService.removeAccessAs(
      manifestId,
      groupId,
      request.user.sub,
    );
  }

  @ApiOperation({ summary: "Remove a manifest from user's list" })
  @UseGuards(AuthGuard)
  @Delete('/remove-manifest/:manifestId')
  async removeManifestFromUser(
    @Param('manifestId') manifestId: number,
    @Req() request,
  ) {
    return await this.linkManifestGroupService.removeManifestFromUser(
      manifestId,
      request.user.sub,
    );
  }
}

const optionalNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/**
 * The media of a canvas-media request, keeping only the fields the creation
 * pipeline reads. Each needs an http(s) URL.
 */
export function canvasMediaFromBody(media: unknown): CreationMedia[] {
  if (!Array.isArray(media) || media.length === 0) {
    throw new BadRequestException('media must be a non-empty array.');
  }
  return media.map((item, index) => {
    const value =
      item && typeof item === 'object' ? (item as any).value : undefined;
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) {
      throw new BadRequestException(`media ${index + 1} needs an http(s) URL.`);
    }
    const { label, width, height, duration } = item as Record<string, unknown>;
    return {
      value: value.trim(),
      label: typeof label === 'string' ? label : undefined,
      width: optionalNumber(width),
      height: optionalNumber(height),
      duration: optionalNumber(duration),
    };
  });
}
