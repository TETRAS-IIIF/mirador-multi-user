import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { ModerationService } from './moderation.service';
import { SetModerationDto } from './dto/set-moderation.dto';
import {
  parseModerationReportsQuery,
  parseModerationSnapshotsQuery,
} from './moderation.query';

/**
 * Admin moderation of published snapshots. Login sessions only: personal
 * access tokens are refused (no `@ApiTokenAccess()`).
 */
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('moderation')
export class ModerationController {
  constructor(
    private readonly moderation: ModerationService,
    private readonly settingsService: SettingsService,
  ) {}

  /** Admin status read from the database, not from the token. */
  private async assertAdmin(request): Promise<void> {
    if (!(await this.settingsService.isAdmin(Number(request.user.sub)))) {
      throw new ForbiddenException('Only administrators can do this');
    }
  }

  @ApiOperation({
    summary:
      'Admin: one page of snapshots, filtered by moderation, listing and open reports',
  })
  @Get('snapshots')
  async listSnapshots(@Query() query: Record<string, unknown>, @Req() request) {
    await this.assertAdmin(request);
    return this.moderation.listSnapshots(parseModerationSnapshotsQuery(query));
  }

  @ApiOperation({
    summary: 'Admin: set a snapshot to ok, unlisted or taken down',
  })
  @Patch('snapshots/:id')
  async setModeration(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SetModerationDto,
    @Req() request,
  ) {
    await this.assertAdmin(request);
    return this.moderation.setModeration(
      id,
      body.moderation,
      body.resolveReports === true,
    );
  }

  @ApiOperation({ summary: 'Admin: one page of reports (open by default)' })
  @Get('reports')
  async listReports(@Query() query: Record<string, unknown>, @Req() request) {
    await this.assertAdmin(request);
    return this.moderation.listReports(parseModerationReportsQuery(query));
  }

  @ApiOperation({ summary: 'Admin: mark a report as handled' })
  @Post('reports/:id/resolve')
  @HttpCode(200)
  async resolveReport(@Param('id', ParseIntPipe) id: number, @Req() request) {
    await this.assertAdmin(request);
    return this.moderation.resolveReports([id]);
  }
}
