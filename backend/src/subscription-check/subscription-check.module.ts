import { Global, Module } from '@nestjs/common';
import { SubscriptionCheckService } from './subscription-check.service';

/** Global so the AuthGuard can reach the service from every module. */
@Global()
@Module({
  providers: [SubscriptionCheckService],
  exports: [SubscriptionCheckService],
})
export class SubscriptionCheckModule {}
