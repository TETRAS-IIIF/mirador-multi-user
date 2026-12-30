import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  SetMetadata,
  ForbiddenException,
  UseGuards,
} from '@nestjs/common';
import { LinkGroupProjectService } from './link-group-project.service';
import { AuthGuard } from '../../auth/auth.guard';
import { AddProjectToGroupDto } from './dto/addProjectToGroupDto';
import { CreateProjectDto } from '../../BaseEntities/project/dto/create-project.dto';
import { UpdateProjectGroupDto } from './dto/updateProjectGroupDto';
import { UpdateAccessToProjectDto } from './dto/updateAccessToProjectDto';
import { ActionType } from '../../enum/actions';
import { GroupProjectRights } from '../../enum/rights';
import { assertCanShare } from '../../utils/sharing-rights';
import { assertGroupRight } from '../../utils/group-rights';
import {
  assertProjectRight,
  READ_RIGHTS,
  WRITE_RIGHTS,
} from '../../utils/project-rights';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { LinkGroupProject } from './entities/link-group-project.entity';
import { LockProjectDto } from './dto/lockProjectDto';
import { CreateSnapshotDto } from '../../BaseEntities/snapshot/dto/create-snapshot.dto';
import { RepublishSnapshotDto } from '../../BaseEntities/snapshot/dto/republish-snapshot.dto';
import { Snapshot } from '../../BaseEntities/snapshot/entities/snapshot.entity';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';
import { PlansService } from '../../plans/plans.service';
import { PublishPolicyService } from '../../publish-policy/publish-policy.service';

import { ListQueryDto } from '../../utils/paged-list/list-query.dto';
import { pageList } from '../../utils/paged-list/paged-list';

@ApiBearerAuth()
@ApiTokenAccess()
@Controller('link-group-project')
export class LinkGroupProjectController {
  constructor(
    private readonly linkGroupProjectService: LinkGroupProjectService,
    private readonly linkUserGroupService: LinkUserGroupService,
    private readonly publishPolicy: PublishPolicyService,
    private readonly plans: PlansService,
  ) {}

  @ApiOperation({
    summary: 'Find all Link between group and project for a specific group Id',
  })
  @UseGuards(AuthGuard)
  @Get('/:groupId')
  async getAllGroupProjects(@Param('groupId') groupId: number, @Req() request) {
    await assertGroupRight(
      this.linkUserGroupService,
      request.user.sub,
      groupId,
    );
    return await this.linkGroupProjectService.findAllGroupProjectByUserGroupId(
      groupId,
    );
  }

  @UseGuards(AuthGuard)
  @Get('/project/relation/:projectId')
  async getProjectRelation(
    @Param('projectId') projectId: number,
    @Req() request,
  ) {
    await assertProjectRight(
      this.linkGroupProjectService,
      request.user.sub,
      projectId,
      READ_RIGHTS,
    );
    return this.linkGroupProjectService.getProjectRelations(projectId);
  }

  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Post('/project/lock')
  async handleLockProject(
    @Body() lockProjectDto: LockProjectDto,
    @Req() request,
  ) {
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      lockProjectDto.projectId,
      async () => {
        return this.linkGroupProjectService.lockProject(
          lockProjectDto.projectId,
          lockProjectDto.lock,
          request.user.sub,
        );
      },
    );
  }

  @ApiOperation({ summary: 'Update project relation and rights on it' })
  @ApiBody({ type: UpdateProjectGroupDto })
  @ApiOkResponse({
    description: 'The project user have access and his rights on it',
    type: LinkGroupProject,
    isArray: true,
  })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Patch('/updateProject/')
  async update(
    @Body() updateProjectGroupDto: UpdateProjectGroupDto,
    @Req() request,
  ) {
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      updateProjectGroupDto.project.id,
      async () => {
        return this.linkGroupProjectService.updateProject(
          updateProjectGroupDto,
          request.user.sub,
        );
      },
    );
  }

  @ApiOperation({ summary: 'Allow a group to access a project' })
  @ApiBody({ type: AddProjectToGroupDto })
  @ApiOkResponse({
    description:
      'The group that can access given project and there rights on it',
    type: LinkGroupProject,
    isArray: true,
  })
  @UseGuards(AuthGuard)
  @Post('/project/add')
  async addProjectToGroup(
    @Body() addProjectToGroupDto: AddProjectToGroupDto,
    @Req() request,
  ) {
    const link = await this.linkGroupProjectService.getHighestRightForProject(
      request.user.sub,
      addProjectToGroupDto.projectId,
    );
    const rights = assertCanShare(
      link?.rights,
      addProjectToGroupDto.rights,
      GroupProjectRights.READER,
    );
    await this.plans.assertCanShare('project', addProjectToGroupDto.projectId, {
      groupId: addProjectToGroupDto.groupId,
    });
    return this.linkGroupProjectService.addProjectToGroup({
      ...addProjectToGroupDto,
      rights,
    });
  }

  @ApiOperation({ summary: 'Change access to a project for a specific group' })
  @ApiBody({ type: UpdateAccessToProjectDto })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Patch('/change-rights')
  @HttpCode(204)
  async updateAccessToProject(
    @Body() updateAccessToProjectDto: UpdateAccessToProjectDto,
    @Req() request,
  ) {
    await assertProjectRight(
      this.linkGroupProjectService,
      request.user.sub,
      updateAccessToProjectDto.projectId,
      WRITE_RIGHTS,
    );
    return this.linkGroupProjectService.updateAccessToProject(
      updateAccessToProjectDto,
      request.user.sub,
    );
  }

  @ApiOperation({ summary: 'delete a project' })
  @SetMetadata('action', ActionType.DELETE)
  @UseGuards(AuthGuard)
  @Delete('/delete/project/:projectId')
  async deleteProject(@Param('projectId') project_id: number, @Req() request) {
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      project_id,
      async (linkEntity) => {
        return this.linkGroupProjectService.deleteProject(
          linkEntity.project.id,
        );
      },
    );
  }

  @ApiOperation({ summary: 'Remove access to a project to a specific group' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Delete('/project/:projectId/:groupId')
  async deleteGroupProjectLink(
    @Param('projectId') projectId: number,
    @Param('groupId') groupId: number,
    @Req() request,
  ) {
    // Checks the caller's rights against the link being removed (403).
    return this.linkGroupProjectService.removeAccessAs(
      projectId,
      groupId,
      request.user.sub,
    );
  }

  @ApiOperation({ summary: "Remove a project from user's list" })
  @UseGuards(AuthGuard)
  @Delete('/remove-project/:projectId')
  async removeProjectFromUser(
    @Param('projectId') projectId: number,
    @Req() request,
  ) {
    return await this.linkGroupProjectService.removeProjectFromUser(
      projectId,
      request.user.sub,
    );
  }

  @ApiOperation({
    summary: 'Search for a project that a specific group can access',
  })
  @ApiOkResponse({
    description: 'The project and rights for the user on it',
    type: LinkGroupProject,
    isArray: true,
  })
  @UseGuards(AuthGuard)
  @Get('/search/:UserGroupId/:partialProjectName')
  async lookingForProject(
    @Param('partialProjectName') partialProjectName: string,
    @Param('UserGroupId') userGroupId: number,
    @Req() request,
  ) {
    await assertGroupRight(
      this.linkUserGroupService,
      request.user.sub,
      userGroupId,
    );
    return this.linkGroupProjectService.searchForUserGroupProjectWithPartialProjectName(
      partialProjectName,
      userGroupId,
    );
  }

  @ApiOperation({ summary: 'Project creation' })
  @ApiBody({ type: CreateProjectDto })
  @UseGuards(AuthGuard)
  @Post('/project/')
  async createProject(
    @Body() createProjectDto: CreateProjectDto,
    @Req() request,
  ) {
    await this.plans.assertCanCreateProject(request.user.sub);
    // The owner is the caller, whatever the body says. Fields are picked so
    // that an `id` (or a lock, tags...) in the body cannot overwrite a row.
    const { title, description, thumbnailUrl, userWorkspace, metadata } =
      createProjectDto;
    return this.linkGroupProjectService.createProject({
      title,
      description,
      thumbnailUrl,
      userWorkspace,
      metadata,
      ownerId: request.user.sub,
    });
  }

  @ApiOperation({ summary: 'Get all users that can access the project' })
  @ApiOkResponse({
    description: 'The project user have access and his rights on it',
    type: LinkGroupProject,
    isArray: true,
  })
  @UseGuards(AuthGuard)
  @Get('/user/projects/:userId')
  async getAllUsersProjects(
    @Param('userId') userId: number,
    @Req() request,
    @Query() query?: ListQueryDto,
  ) {
    if (request.user.sub == userId) {
      return pageList(
        await this.linkGroupProjectService.findAllUserProjects(userId),
        query,
      );
    } else {
      throw new ForbiddenException(
        'you are not allowed to request for this projects',
      );
    }
  }

  @ApiOperation({ summary: 'Duplicate a project' })
  @ApiOkResponse({
    description: 'Duplicate a project',
    type: LinkGroupProject,
    isArray: true,
  })
  @ApiQuery({
    name: 'copyAnnotations',
    required: false,
    description:
      'Copy the annotations into the duplicate (default). `false` creates the duplicate without annotations.',
  })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Post('/project/duplicate/:projectId')
  async duplicateProject(
    @Param('projectId') projectId: number,
    @Query('copyAnnotations') copyAnnotationsParam: unknown,
    @Req() request,
  ) {
    // Only the exact string "false" turns the copy off; anything else
    // (missing, repeated, other values) keeps the default.
    const copyAnnotations = !(
      typeof copyAnnotationsParam === 'string' &&
      copyAnnotationsParam.toLowerCase() === 'false'
    );
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      projectId,
      async () => {
        await this.plans.assertCanCreateProject(request.user.sub);
        return this.linkGroupProjectService.duplicateProject(
          projectId,
          request.user.sub,
          { copyAnnotations },
        );
      },
    );
  }

  @ApiOperation({ summary: 'Create project snapshot' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Post('/snapshot/')
  async generateSnapshot(
    @Body() createSnapshotDto: CreateSnapshotDto,
    @Req() request,
  ) {
    createSnapshotDto.creatorId = request.user.sub;
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      createSnapshotDto.projectId,
      async () => {
        await this.publishPolicy.assertCanPublish(
          request.user.sub,
          createSnapshotDto.projectId,
        );
        return await this.linkGroupProjectService.generateProjectSnapshot(
          createSnapshotDto,
          request.user.sub,
        );
      },
    );
  }

  @ApiOperation({ summary: 'update Snapshot' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Post('/snapshot/update')
  async updateSnapshot(@Body() updateSnapshotDto, @Req() request) {
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      updateSnapshotDto.projectId,
      async () => {
        await this.publishPolicy.assertCanPublish(
          request.user.sub,
          updateSnapshotDto.projectId,
        );
        return await this.linkGroupProjectService.updateSnapshot(
          updateSnapshotDto.title,
          updateSnapshotDto.snapshotId,
          updateSnapshotDto.projectId,
        );
      },
    );
  }

  @ApiOperation({
    summary: 'Update a snapshot from its project',
    description:
      'Replaces the snapshot content with the project as it is now. The link (hash), title, Explore card, thumbnail, listing and moderation stay.',
  })
  @ApiBody({ type: RepublishSnapshotDto })
  @ApiOkResponse({
    description: 'The updated snapshot, without its content',
    type: Snapshot,
  })
  @ApiBadRequestResponse({ description: 'The project has no workspace' })
  @ApiForbiddenResponse({
    description: 'No update right on the project, or publishing is disabled',
  })
  @ApiNotFoundResponse({ description: 'The snapshot is not in this project' })
  @ApiConflictResponse({
    description: 'The snapshot was taken down by an administrator',
  })
  @ApiPayloadTooLargeResponse({
    description: 'The workspace is over SNAPSHOT_MAX_SIZE_MB',
  })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Post('/snapshot/republish')
  @HttpCode(200)
  async republishSnapshot(
    @Body() republishSnapshotDto: RepublishSnapshotDto,
    @Req() request,
  ) {
    const { snapshotId, projectId } = republishSnapshotDto;
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      projectId,
      async () => {
        await this.publishPolicy.assertCanPublish(request.user.sub, projectId);
        return await this.linkGroupProjectService.republishSnapshot(
          snapshotId,
          projectId,
        );
      },
    );
  }

  @ApiOperation({ summary: 'delete snapshot' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Delete('/snapshot/delete/:snapshotId/:projectId')
  async deleteSnapshot(
    @Param('snapshotId') snapshotId: number,
    @Param('projectId') projectId: number,
    @Req() request,
  ) {
    return await this.linkGroupProjectService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      projectId,
      async () => {
        return await this.linkGroupProjectService.deleteSnapshot(
          snapshotId,
          projectId,
        );
      },
    );
  }

  @ApiOperation({ summary: 'Check if project is lock and user can access it' })
  @UseGuards(AuthGuard)
  @Get('/project/isLocked/:projectId')
  async isLocked(@Param('projectId') projectId: number, @Req() request) {
    return await this.linkGroupProjectService.isProjectLocked(
      projectId,
      request.user.sub,
    );
  }
}
