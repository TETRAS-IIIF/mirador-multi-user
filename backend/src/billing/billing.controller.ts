import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { Throttle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { AuthGuard } from '../auth/auth.guard';
import { ForbidImpersonationGuard } from '../auth/forbid-impersonation.guard';
import { User } from '../BaseEntities/users/entities/user.entity';
import { BillingService } from './billing.service';
import { CheckoutDto } from './dto/checkout.dto';
import { Buyer, PaymentsService } from './payments.service';

/** Each call asks Stripe, sometimes several times. */
const StripeThrottle = () => Throttle({ default: { limit: 20, ttl: 60_000 } });

/** The user's own plan. Login sessions only, no personal access token. */
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly payments: PaymentsService,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  @ApiOperation({ summary: 'Your plan, and the plans with their prices' })
  @Get()
  planPage(@Req() request) {
    return this.billing.planPage(Number(request.user.sub));
  }

  @ApiOperation({
    summary:
      'URL to pay for a plan, or to change the one you have (Stripe pages)',
  })
  // An impersonating admin must not buy or cancel for the user.
  @UseGuards(ForbidImpersonationGuard)
  @StripeThrottle()
  @Post('checkout')
  @HttpCode(200)
  async checkout(
    @Body(new ValidationPipe({ whitelist: true })) purchase: CheckoutDto,
    @Req() request,
  ) {
    const user = await this.buyer(request);
    return { url: await this.payments.checkout(user, purchase) };
  }

  @ApiOperation({ summary: 'URL to manage your subscription (Stripe page)' })
  @UseGuards(ForbidImpersonationGuard)
  @StripeThrottle()
  @Post('portal')
  @HttpCode(200)
  async portal(@Req() request) {
    return { url: await this.payments.portal(await this.buyer(request)) };
  }

  @ApiOperation({ summary: 'Read your subscription again from Stripe' })
  @StripeThrottle()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() request) {
    const userId = Number(request.user.sub);
    await this.payments.refresh(userId);
    return this.billing.planPage(userId);
  }

  private async buyer(request): Promise<Buyer> {
    if (!this.payments.isEnabled()) {
      throw new NotFoundException('Plans are not sold on this instance');
    }
    const user = await this.db.getRepository(User).findOne({
      where: { id: Number(request.user.sub) },
      select: { id: true, mail: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }
}
