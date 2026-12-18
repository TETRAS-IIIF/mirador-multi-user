import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ModerationService } from './moderation.service';
import { CreateReportDto } from './dto/create-report.dto';
import { Public } from '../auth/public.decorator';

/** Reports per client address (or signed-in user) and per window. */
export const REPORT_THROTTLE = { limit: 5, ttl: 10 * 60 * 1000 };

/** Public: anyone viewing a published snapshot can report it. */
@Controller('snapshots')
export class SnapshotReportController {
  constructor(private readonly moderation: ModerationService) {}

  @ApiOperation({
    summary:
      'Report a published snapshot to the admins (no login; 404 when the snapshot is not served)',
  })
  @Throttle({ default: REPORT_THROTTLE })
  @Public()
  @Post(':hash/report')
  @HttpCode(201)
  async report(
    @Param('hash') hash: string,
    @Body() body: CreateReportDto,
    @Req() request,
  ) {
    await this.moderation.report(hash, body.reason, body.message, request.ip);
    return { message: 'Report received' };
  }
}
