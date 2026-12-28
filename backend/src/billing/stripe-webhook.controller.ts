import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import type { RawBodyRequest } from '../config/json-body';
import { PaymentsService } from './payments.service';

/** Called by Stripe, which signs its requests instead of logging in. */
@ApiExcludeController()
@Controller('billing/webhook')
export class StripeWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @SkipThrottle({ default: true, auth: true })
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest,
    @Headers('stripe-signature') signature?: string,
  ) {
    await this.payments.handleEvent(
      this.payments.verifiedEvent(request.rawBody, signature),
    );
    return { received: true };
  }
}
