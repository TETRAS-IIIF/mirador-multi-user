import {
  Controller,
  Delete,
  ForbiddenException,
  Param,
  ParseIntPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserManagementService } from './user-management.service';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { SettingsService } from '../BaseEntities/setting/setting.service';

@Controller('user-management') // Base route
export class UserManagementController {
  constructor(
    private readonly userManagementService: UserManagementService,
    private readonly settingsService: SettingsService,
  ) {}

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
