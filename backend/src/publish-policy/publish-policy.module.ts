import { Global, Module } from '@nestjs/common';
import { PublishPolicyService } from './publish-policy.service';

/** Global: snapshot routes and, later, Explore use the same policy. */
@Global()
@Module({
  providers: [PublishPolicyService],
  exports: [PublishPolicyService],
})
export class PublishPolicyModule {}
