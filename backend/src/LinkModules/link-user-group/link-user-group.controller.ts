import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  NotFoundException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { LinkUserGroupService } from './link-user-group.service';
import { CreateLinkUserGroupDto } from './dto/create-link-user-group.dto';
import { UpdateLinkUserGroupDto } from './dto/update-link-user-group.dto';
import { AuthGuard } from '../../auth/auth.guard';
import { CreateUserGroupDto } from '../../BaseEntities/user-group/dto/create-user-group.dto';
import { SignUpDto } from './dto/sign-up.dto';
import { ActionType } from '../../enum/actions';
import { User_UserGroupRights } from '../../enum/rights';
import {
  assertCanRemoveLink,
  assertCanShare,
} from '../../utils/sharing-rights';
import { assertGroupRight } from '../../utils/group-rights';
import { User } from '../../BaseEntities/users/entities/user.entity';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { SettingKeys } from '../../BaseEntities/setting/utils.setting';
import { LinkGroupProject } from '../link-group-project/entities/link-group-project.entity';
import { LinkUserGroup } from './entities/link-user-group.entity';
import { UpdateUserGroupDto } from './dto/update-user-group.dto';
import { Language } from '../../utils/email/utils';
import { AuthThrottle } from '../../config/throttle';
import {
  NEUTRAL_EMAIL_ANSWER,
  ResendConfirmationLinkDto,
} from '../../auth/dto/email-request.dto';
import {
  ApiTokenAccess,
  NoApiToken,
} from '../../api-token/api-token.decorators';
import { PlansService } from '../../plans/plans.service';
import { Public } from '../../auth/public.decorator';

@ApiBearerAuth()
@ApiTokenAccess()
@Controller('link-user-group')
export class LinkUserGroupController {
  constructor(
    private readonly linkUserGroupService: LinkUserGroupService,
    private readonly settingsService: SettingsService,
    private readonly jwtService: JwtService,
    private readonly plans: PlansService,
  ) {}

  @ApiOperation({ summary: 'Return all user that are part of the group' })
  @ApiOkResponse({
    description: 'Return all users for group and there rights',
    type: LinkUserGroup,
    isArray: true,
  })
  @SetMetadata('action', ActionType.READ)
  @UseGuards(AuthGuard)
  @Get('/users/:groupId')
  async getAllUsersForGroup(@Param('groupId') groupId: number, @Req() request) {
    return await this.linkUserGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      groupId,
      async () => {
        return this.linkUserGroupService.findAllUsersForGroup(groupId);
      },
    );
  }

  @ApiOperation({
    summary: 'Find all groups where a user is part of the group',
  })
  @ApiOkResponse({
    description: 'The groups the user can access and his rights on them',
    type: LinkGroupProject,
    isArray: true,
  })
  @SetMetadata('action', ActionType.READ)
  @UseGuards(AuthGuard)
  @Get('/groups/:userId')
  getAllGroupForUser(@Param('userId') userId: number, @Req() request) {
    if (userId == request.user.sub) {
      return this.linkUserGroupService.findALlGroupsForUser(userId);
    }
  }

  @ApiOperation({ summary: 'Get the rights of the users on the group' })
  @ApiOkResponse({
    description: 'Does the user can access to userGroup ?',
    isArray: false,
  })
  @UseGuards(AuthGuard)
  @Get('/access/:userId/:groupId')
  async getAccessToGroup(
    @Param('userId') userId: number,
    @Param('groupId') groupId: number,
    @Req() request,
  ) {
    await assertGroupRight(
      this.linkUserGroupService,
      request.user.sub,
      groupId,
    );
    return this.linkUserGroupService.getAccessForUserToGroup(userId, groupId);
  }

  @ApiOperation({
    summary: 'Create a user: public sign-up, or an admin creating an account',
  })
  @ApiOkResponse({
    description: 'The user creation route',
    type: SignUpDto,
    isArray: false,
  })
  @AuthThrottle()
  @ApiForbiddenResponse({ description: 'Account creation is disabled' })
  @Public()
  @Post('/user')
  @HttpCode(201)
  async createUser(@Body() signUpDto: SignUpDto, @Req() request: Request) {
    if (!(await this.isAdminRequest(request))) {
      const [allowNewUser, classicAuthentication] = await Promise.all([
        this.settingsService.get(SettingKeys.ALLOW_NEW_USER),
        this.settingsService.get(SettingKeys.CLASSIC_AUTHENTICATION),
      ]);
      // Same rule as the sign-up link on the landing page.
      if (allowNewUser !== 'true' || classicAuthentication !== 'true') {
        throw new ForbiddenException('Account creation is disabled.');
      }
    }
    // Only these fields are read from the body; the service sets the rest.
    return await this.linkUserGroupService.createUser({
      mail: signUpDto.mail,
      name: signUpDto.name,
      password: signUpDto.password,
      preferredLanguage: Object.values(Language).includes(
        signUpDto.preferredLanguage as Language,
      )
        ? (signUpDto.preferredLanguage as Language)
        : Language.ENGLISH,
    });
  }

  /**
   * True when the request carries a valid token of a confirmed admin. The
   * route stays public: a missing or invalid token just means "not admin".
   */
  private async isAdminRequest(request: Request): Promise<boolean> {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) {
      return false;
    }
    try {
      const payload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_SECRET,
      });
      if (!payload?.isEmailConfirmed || !payload.sub) {
        return false;
      }
      return (await this.settingsService.isAdmin(payload.sub)) === true;
    } catch {
      return false;
    }
  }

  @ApiOperation({ summary: 'Create a group' })
  @ApiOkResponse({
    description: 'The group creation route',
    type: CreateUserGroupDto,
    isArray: false,
  })
  @UseGuards(AuthGuard)
  @Post('/group')
  createGroup(@Body() createUserGroupDto: CreateUserGroupDto, @Req() request) {
    // Only the title comes from the body: the owner and first admin is the
    // caller, and an `id` in the body must not turn this into an update.
    return this.linkUserGroupService.createUserGroup({
      title: createUserGroupDto.title,
      type: createUserGroupDto.type,
      ownerId: request.user.sub,
      user: { id: request.user.sub } as User,
    });
  }

  @ApiOperation({ summary: 'Grant access to a group to a user' })
  @ApiOkResponse({
    description: 'The project and the rights of the user on it',
    type: LinkGroupProject,
    isArray: false,
  })
  @UseGuards(AuthGuard)
  @Post('/access')
  async grantAccess(
    @Body() grantAccessToGroupDto: CreateLinkUserGroupDto,
    @Req() request,
  ) {
    const link = await this.linkUserGroupService.getHighestRightForGroup(
      grantAccessToGroupDto.user_groupId,
      request.user.sub,
    );
    const rights = assertCanShare(
      link?.rights,
      grantAccessToGroupDto.rights,
      User_UserGroupRights.READER,
    );
    await this.plans.assertCanShare(
      'group',
      grantAccessToGroupDto.user_groupId,
      { userId: grantAccessToGroupDto.userId },
    );
    return this.linkUserGroupService.GrantAccessToUserGroup({
      ...grantAccessToGroupDto,
      rights,
    });
  }

  @ApiOperation({
    summary:
      'Resend the confirmation mail. Same answer whether or not the account exists',
  })
  @AuthThrottle()
  @Public()
  @Post('resend-confirmation-link')
  @HttpCode(200)
  resendConfirmationLink(@Body() body: ResendConfirmationLinkDto) {
    this.linkUserGroupService.requestConfirmationLink(
      body.email,
      body.language,
    );
    return NEUTRAL_EMAIL_ANSWER;
  }

  @ApiOperation({
    summary: 'Deprecated: use POST resend-confirmation-link',
    deprecated: true,
  })
  @AuthThrottle()
  @Public()
  @Get('resend-confirmation-link/:email/:language')
  resendConfirmationLinkDeprecated(
    @Param('email') email: string,
    @Param('language') language: string,
  ) {
    this.linkUserGroupService.requestConfirmationLink(email, language);
    return NEUTRAL_EMAIL_ANSWER;
  }

  @ApiOperation({
    summary:
      'search for a user personnalGroup with a string matching the start of his title',
  })
  @ApiOkResponse({
    description: 'Looking for for user',
    isArray: false,
  })
  @UseGuards(AuthGuard)
  @Get('/looking-for-user/:partialString')
  lookingForUser(@Param('partialString') partialString: string) {
    return this.linkUserGroupService.searchForUserGroup(partialString);
  }

  @ApiOperation({
    summary: 'search for a group with a string matching the start of his title',
  })
  @ApiOkResponse({
    description: 'Looking for userGroup',
    isArray: false,
  })
  @UseGuards(AuthGuard)
  @Get('/looking-for-userGroups/:partialString')
  lookingForUserGroups(@Param('partialString') partialString: string) {
    return this.linkUserGroupService.searchForGroups(partialString);
  }

  @ApiOperation({ summary: 'Get your personnal group' })
  @ApiOkResponse({
    description: "The personal user's userGroup",
    type: LinkGroupProject,
    isArray: true,
  })
  @UseGuards(AuthGuard)
  @Get('/user-personal-group/:userId')
  getUserPersonalGroup(@Param('userId') userId: number, @Req() request) {
    if (userId == request.user.sub) {
      return this.linkUserGroupService.findUserPersonalGroup(userId);
    }
    throw new ForbiddenException(
      'you are not allowed to access to this information',
    );
  }

  @ApiOperation({ summary: 'Change access to a group for a specific user' })
  @ApiOkResponse({
    description: "The project updated and the user's rights on it",
    type: LinkGroupProject,
    isArray: true,
  })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Patch('/change-access')
  async changeAccess(
    @Body() grantAccessToGroupDto: UpdateLinkUserGroupDto,
    @Req() request,
  ) {
    return await this.linkUserGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      grantAccessToGroupDto.groupId,
      async () => {
        return this.linkUserGroupService.ChangeAccessToUserGroup(
          grantAccessToGroupDto.groupId,
          grantAccessToGroupDto.userId,
          grantAccessToGroupDto.rights,
          request.user.sub,
        );
      },
    );
  }

  @ApiOperation({ summary: 'Update group' })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Patch('/update-group')
  async updateGroup(
    @Body() updateGroupDto: UpdateUserGroupDto,
    @Req() request,
  ) {
    return await this.linkUserGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      updateGroupDto.id,
      async () => {
        // Only the descriptive fields: owner, type and rights are not
        // editable here (no ownership transfer through this route).
        const { id, title, description, thumbnailUrl } = updateGroupDto;
        const changes = Object.fromEntries(
          Object.entries({ title, description, thumbnailUrl }).filter(
            ([, value]) => value !== undefined,
          ),
        );
        return this.linkUserGroupService.updateGroup({
          ...changes,
          id,
        } as UpdateUserGroupDto);
      },
    );
  }

  @ApiOperation({ summary: 'Remove access to a group' })
  @ApiOkResponse({
    description: 'Remove access to userGroup',
    isArray: false,
  })
  @SetMetadata('action', ActionType.UPDATE)
  @UseGuards(AuthGuard)
  @Delete('/remove-access/:groupId/:userId')
  async removeAccess(
    @Param('groupId') groupId: number,
    @Param('userId') userId: number,
    @Req() request,
  ) {
    return await this.linkUserGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      groupId,
      async (callerLink) => {
        // An editor cannot remove an admin; removing yourself is leaving.
        const member = await this.linkUserGroupService.getHighestRightForGroup(
          groupId,
          userId,
        );
        if (!member) {
          throw new NotFoundException(
            `User ${userId} is not a member of group ${groupId}`,
          );
        }
        assertCanRemoveLink(
          callerLink.rights,
          member.rights,
          Number(userId) === Number(request.user.sub),
        );
        return this.linkUserGroupService.RemoveAccessToUserGroup(
          groupId,
          userId,
        );
      },
    );
  }

  @ApiOperation({ summary: 'Remove a user from a group' })
  @SetMetadata('action', ActionType.DELETE)
  @Delete('/group/:groupId')
  @UseGuards(AuthGuard)
  async remove(@Param('groupId') id: number, @Req() request) {
    return await this.linkUserGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      id,
      async () => {
        return this.linkUserGroupService.removeGroupFromLinkEntity(+id);
      },
    );
  }

  @ApiOperation({ summary: 'get user name with id' })
  @UseGuards(AuthGuard)
  @Get('/user/name/:userId')
  async getUserNameWithId(@Param('userId') userId: number) {
    return await this.linkUserGroupService.getUserNameWithId(userId);
  }

  @ApiOperation({ summary: 'Get all users' })
  @SetMetadata('action', ActionType.ADMIN)
  @Get('/users')
  @NoApiToken()
  @UseGuards(AuthGuard)
  async getAllUsers(@Req() request) {
    const userPersonalGroup =
      await this.linkUserGroupService.findUserPersonalGroup(request.user.sub);
    return await this.linkUserGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      userPersonalGroup.id,
      async () => {
        return await this.linkUserGroupService.getAllUsers();
      },
    );
  }

  @ApiOperation({ summary: 'update user preferred language' })
  @SetMetadata('action', ActionType.UPDATE)
  @Patch('/updateLanguage/:userId')
  @NoApiToken()
  @UseGuards(AuthGuard)
  async updateUserLanguage(
    @Param('userId') userId: number,
    @Req() request,
    @Body() preferredLanguageDto: { preferredLanguage: Language },
  ) {
    if (Number(userId) !== Number(request.user.sub)) {
      throw new ForbiddenException('You can only change your own language.');
    }
    const userPersonalGroup =
      await this.linkUserGroupService.findUserPersonalGroup(request.user.sub);
    return await this.linkUserGroupService.checkPolicies(
      request.metadata.action,
      request.user.sub,
      userPersonalGroup.id,
      async () => {
        return await this.linkUserGroupService.updateUserLanguage(
          userId,
          preferredLanguageDto.preferredLanguage,
        );
      },
    );
  }

  @ApiOperation({ summary: 'leaving group' })
  @Delete('/leaving-group/:groupId')
  @UseGuards(AuthGuard)
  async leavingGroup(@Param('groupId') groupId: number, @Req() request) {
    return this.linkUserGroupService.RemoveAccessToUserGroup(
      groupId,
      request.user.sub,
    );
  }

  @ApiOperation({ summary: 'validate a user account' })
  @UseGuards(AuthGuard)
  @HttpCode(201)
  @Patch('/validate-user/:userId')
  @NoApiToken()
  async validateUserAccount(@Param('userId') userId: number, @Req() request) {
    return this.linkUserGroupService.validateUser(userId, request.user.sub);
  }
}
