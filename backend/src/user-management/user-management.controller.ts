import {
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Post,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserManagementService } from './user-management.service';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { UsersService } from '../BaseEntities/users/users.service';
import {
  parseAdminUsersPageQuery,
  parseAdminUsersQuery,
} from './admin-users.query';
import { adminUsersCsv, MAX_EXPORT_ROWS } from './admin-users.csv';
import { AuthService } from '../auth/auth.service';
import { EmailServerService } from '../utils/email/email.service';
import { User } from '../BaseEntities/users/entities/user.entity';

@Controller('user-management') // Base route
export class UserManagementController {
  constructor(
    private readonly userManagementService: UserManagementService,
    private readonly settingsService: SettingsService,
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly emailService: EmailServerService,
  ) {}

  /** The user an admin acts on, or 404. */
  private async targetUser(userId: number): Promise<User> {
    const user = await this.usersService.findOne(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  /** Admin status read from the database, not from the token. */
  private async assertAdmin(request): Promise<void> {
    if (!(await this.settingsService.isAdmin(Number(request.user.sub)))) {
      throw new ForbiddenException('Only administrators can do this');
    }
  }

  @ApiOperation({
    summary:
      'Admin: one page of users, with search, filter, sort and what each owns',
  })
  @UseGuards(AuthGuard)
  @Get('/users')
  async listUsers(@Query() query: Record<string, unknown>, @Req() request) {
    await this.assertAdmin(request);
    return this.usersService.findAdminUsersPage(
      parseAdminUsersPageQuery(query),
    );
  }

  @ApiOperation({
    summary: 'Admin: the users matching a search and filter, as CSV',
  })
  @UseGuards(AuthGuard)
  @Get('/users/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="users.csv"')
  @Header('Cache-Control', 'no-store')
  async exportUsers(@Query() query: Record<string, unknown>, @Req() request) {
    await this.assertAdmin(request);
    const users = await this.usersService.findAdminUsers(
      parseAdminUsersQuery(query),
      MAX_EXPORT_ROWS,
    );
    return adminUsersCsv(users);
  }

  @ApiOperation({
    summary: 'Admin: one user, what they own, and their latest items',
  })
  @UseGuards(AuthGuard)
  @Get('/users/:userId')
  async getUser(@Param('userId', ParseIntPipe) userId: number, @Req() request) {
    await this.assertAdmin(request);
    const detail = await this.usersService.findAdminUserDetail(userId);
    if (!detail) {
      throw new NotFoundException('User not found');
    }
    return detail;
  }

  @ApiOperation({
    summary:
      'Admin: suspend an account (no login, sessions ended, data kept). Not for admins',
  })
  @UseGuards(AuthGuard)
  @Post('/users/:userId/suspend')
  @HttpCode(204)
  async suspendUser(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request,
  ) {
    await this.assertAdmin(request);
    const user = await this.targetUser(userId);
    // Also keeps an admin from suspending themselves.
    if (user._isAdmin) {
      throw new ConflictException('An admin account cannot be suspended');
    }
    await this.usersService.setSuspended(userId, true);
  }

  @ApiOperation({ summary: 'Admin: reactivate a suspended account' })
  @UseGuards(AuthGuard)
  @Post('/users/:userId/reactivate')
  @HttpCode(204)
  async reactivateUser(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request,
  ) {
    await this.assertAdmin(request);
    await this.targetUser(userId);
    await this.usersService.setSuspended(userId, false);
  }

  @ApiOperation({
    summary: 'Admin: send the sign-up confirmation mail again',
  })
  @UseGuards(AuthGuard)
  @Post('/users/:userId/resend-confirmation')
  @HttpCode(204)
  async resendConfirmation(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request,
  ) {
    await this.assertAdmin(request);
    const user = await this.targetUser(userId);
    if (user.isEmailConfirmed && user.termsValidatedAt) {
      throw new ConflictException('This account is already confirmed');
    }
    await this.emailService.sendConfirmationEmail({
      to: user.mail,
      purpose: 'signUp',
      userName: user.name,
      language: user.preferredLanguage,
    });
  }

  @ApiOperation({
    summary: 'Admin: mail the user a link to choose a new password',
  })
  @UseGuards(AuthGuard)
  @Post('/users/:userId/password-reset')
  @HttpCode(204)
  async sendPasswordReset(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request,
  ) {
    await this.assertAdmin(request);
    const user = await this.targetUser(userId);
    await this.authService.sendResetLinkIfAccountExists(user.mail);
  }

  @ApiOperation({
    summary: 'Delete a user: any user for an admin, otherwise only yourself',
  })
  @ApiOkResponse({
    description: 'Delete user',
    isArray: false,
  })
  @UseGuards(AuthGuard)
  @Delete('/delete/:userId')
  async removeAccess(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request,
  ) {
    const callerId = Number(request.user.sub);
    if (await this.settingsService.isAdmin(callerId)) {
      return this.userManagementService.deleteUserProcess(userId);
    }
    // Anyone else may only delete their own account. 403, not 401: the
    // frontend logs the user out on any 401.
    if (userId !== callerId) {
      throw new ForbiddenException('You can only delete your own account');
    }
    return this.userManagementService.deleteUserProcess(callerId);
  }
}
