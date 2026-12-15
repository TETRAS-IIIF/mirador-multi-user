import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '../../auth/auth.guard';
import { UserUsageService } from './user-usage.service';

@ApiBearerAuth()
@Controller('users/me')
export class UserUsageController {
  constructor(private readonly usage: UserUsageService) {}

  @ApiOperation({
    summary:
      'What you own (projects, manifests, media), the disk it takes, and the limits of your plan (null: none)',
  })
  @ApiOkResponse({ description: 'Cached for 5 minutes' })
  @UseGuards(AuthGuard)
  @Get('usage')
  getUsage(@Req() request) {
    return this.usage.getUsage(Number(request.user.sub));
  }
}
