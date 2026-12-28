import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Put,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuthGuard } from '../auth/auth.guard';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { User } from '../BaseEntities/users/entities/user.entity';
import { BillingService, PlanStatus } from './billing.service';
import { GrantPlanDto } from './dto/grant-plan.dto';

/** The plan of a user, seen and set by an administrator. */
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('user-management/users/:userId/plan')
export class AdminPlanController {
  constructor(
    private readonly billing: BillingService,
    private readonly settingsService: SettingsService,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  @ApiOperation({ summary: 'Admin: the plan of a user, and where it is from' })
  @Get()
  async get(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request,
  ): Promise<PlanStatus> {
    await this.assertAdmin(request);
    await this.assertUser(userId);
    return this.billing.statusOf(userId);
  }

  @ApiOperation({
    summary:
      'Admin: give a plan until a date (included), or take it back (plan: null)',
  })
  @Put()
  async set(
    @Param('userId', ParseIntPipe) userId: number,
    @Body(new ValidationPipe({ whitelist: true })) body: GrantPlanDto,
    @Req() request,
  ): Promise<PlanStatus> {
    await this.assertAdmin(request);
    await this.assertUser(userId);
    await this.billing.grant(
      userId,
      body.plan ? { plan: body.plan, until: lastMoment(body.until!) } : null,
    );
    return this.billing.statusOf(userId);
  }

  /** Admin status read from the database, not from the token. */
  private async assertAdmin(request): Promise<void> {
    if (!(await this.settingsService.isAdmin(Number(request.user.sub)))) {
      throw new ForbiddenException('Only administrators can do this');
    }
  }

  private async assertUser(id: number): Promise<void> {
    if (!(await this.db.getRepository(User).existsBy({ id }))) {
      throw new NotFoundException('User not found');
    }
  }
}

/** The end of a day, in the server's time zone; 400 if it is over. */
function lastMoment(day: string): Date {
  const end = new Date(`${day}T23:59:59`);
  if (Number.isNaN(end.getTime()) || end <= new Date()) {
    throw new BadRequestException('The date must be in the future');
  }
  return end;
}
