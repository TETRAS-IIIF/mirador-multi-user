import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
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

@Controller('user-management') // Base route
export class UserManagementController {
  constructor(
    private readonly userManagementService: UserManagementService,
    private readonly settingsService: SettingsService,
    private readonly usersService: UsersService,
  ) {}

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
