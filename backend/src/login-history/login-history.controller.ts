import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { LoginHistoryService } from './login-history.service';

/** Login sessions only: not opened to API tokens. */
@ApiBearerAuth()
@Controller('users/me')
export class LoginHistoryController {
  constructor(private readonly history: LoginHistoryService) {}

  @ApiOperation({
    summary:
      'Your latest successful logins: date, method, network (IP truncated) and browser',
  })
  @UseGuards(AuthGuard)
  @Get('logins')
  list(@Req() request) {
    return this.history.list(Number(request.user.sub));
  }
}
