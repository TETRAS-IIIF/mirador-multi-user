import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiQuery } from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { ProjectAccessService } from '../project-access/project-access.service';
import {
  assertProjectRight,
  READ_RIGHTS,
  WRITE_RIGHTS,
} from '../utils/project-rights';
import {
  CATCHUP_PAGE_SIZE,
  RealtimeEventService,
} from './realtime-event.service';

/**
 * Catch-up for clients that were disconnected (docs/realtime-events.md).
 * Same visibility rules as the socket: readers only get the events of
 * published annotations, writers also get draft and batch events.
 */
@Controller('realtime')
@UseGuards(AuthGuard)
export class RealtimeController {
  constructor(
    private readonly realtime: RealtimeEventService,
    private readonly links: ProjectAccessService,
  ) {}

  @ApiOperation({
    summary:
      'Event log entries of a project after `since` (the last seen event id), ordered by id, capped with a next cursor',
  })
  @ApiQuery({ name: 'projectId', required: true })
  @ApiQuery({
    name: 'since',
    required: false,
    description: 'Last seen event id',
  })
  @Get('events')
  async events(@Query() query: Record<string, any>, @Req() request) {
    const projectId = Number(query.projectId);
    if (!Number.isInteger(projectId)) {
      throw new BadRequestException('projectId is required');
    }
    const since = query.since === undefined ? 0 : Number(query.since);
    if (!Number.isInteger(since) || since < 0) {
      throw new BadRequestException('since must be a non-negative integer');
    }
    const right = await assertProjectRight(
      this.links,
      request.user.sub,
      projectId,
      READ_RIGHTS,
    );
    const { rows, next } = await this.realtime.findAfter(
      projectId,
      since,
      WRITE_RIGHTS.includes(right),
      CATCHUP_PAGE_SIZE,
    );
    return {
      events: rows.map((row) => this.realtime.serialize(row)),
      next,
    };
  }
}
