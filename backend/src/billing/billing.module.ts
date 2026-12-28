import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminPlanController } from './admin-plan.controller';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { Billing } from './entities/billing.entity';
import { PaymentsService } from './payments.service';
import { stripeClientProvider } from './stripe.client';
import { StripeWebhookController } from './stripe-webhook.controller';

/** Global: deleting an account cancels its subscription. */
@Global()
@Module({
  // Registers the table, which PlansService reads too.
  imports: [TypeOrmModule.forFeature([Billing])],
  controllers: [
    BillingController,
    StripeWebhookController,
    AdminPlanController,
  ],
  providers: [stripeClientProvider, PaymentsService, BillingService],
  exports: [PaymentsService],
})
export class BillingModule {}
