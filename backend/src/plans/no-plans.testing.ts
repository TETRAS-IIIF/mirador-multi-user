import { DynamicModule } from '@nestjs/common';
import { NO_LIMITS } from './plans';
import { PlansService } from './plans.service';

/** For tests: an instance without plans, whatever the environment says. */
export const noPlans = {
  isEnabled: () => false,
  planOf: async () => null,
  planForProfile: async () => null,
  limitsOf: async () => NO_LIMITS,
  uploadLimit: async (_userId: number, bytes: number) => ({ bytes }),
  assertCanCreateProject: async () => undefined,
  assertCanStore: async () => undefined,
  assertCanReplaceFile: async () => undefined,
  assertCanShare: async () => undefined,
  assertCanReach: async () => undefined,
  assertCanPublish: async () => undefined,
  assertApiAccess: async () => undefined,
  assertCanCreateApiToken: async () => undefined,
} as unknown as PlansService;

class NoPlansModule {}

export const noPlansModule: DynamicModule = {
  module: NoPlansModule,
  global: true,
  providers: [{ provide: PlansService, useValue: noPlans }],
  exports: [PlansService],
};
