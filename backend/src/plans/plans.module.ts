import { Global, Module } from '@nestjs/common';
import { PlansService } from './plans.service';

/** Global: the AuthGuard and every module with a limit use it. */
@Global()
@Module({
  providers: [PlansService],
  exports: [PlansService],
})
export class PlansModule {}
