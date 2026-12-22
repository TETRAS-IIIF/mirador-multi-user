import { ForbiddenException } from '@nestjs/common';
import { noPlans } from '../plans/no-plans.testing';
import { PublishPolicyService } from './publish-policy.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';

describe('PublishPolicyService', () => {
  const policy = (
    values: Partial<Record<SettingKeys, string | null>>,
    plans = noPlans,
  ) =>
    new PublishPolicyService(
      { get: async (key: SettingKeys) => values[key] ?? null } as any,
      plans,
    );

  it.each([
    ['true', true],
    ['false', false],
    [null, false],
    ['TRUE', false],
  ])('ALLOW_PUBLISH=%p allows publishing: %p', async (value, expected) => {
    const p = policy({ [SettingKeys.ALLOW_PUBLISH]: value });
    expect(await p.isPublishAllowed()).toBe(expected);
    const refused = await p.assertCanPublish(1, 2).then(
      () => false,
      () => true,
    );
    expect(refused).toBe(!expected);
  });

  it.each([
    ['true', 'true', true],
    ['true', 'false', false],
    ['false', 'true', false],
    ['false', 'false', false],
  ])(
    'ALLOW_PUBLISH=%p, EXPLORE_ENABLED=%p: Explore on is %p',
    async (publish, explore, expected) => {
      const p = policy({
        [SettingKeys.ALLOW_PUBLISH]: publish,
        [SettingKeys.EXPLORE_ENABLED]: explore,
      });
      expect(await p.isExploreEnabled()).toBe(expected);
    },
  );

  it('assertCanPublish asks the plan once publishing is on', async () => {
    const full = new ForbiddenException('plan');
    const plans = {
      assertCanPublish: jest.fn().mockRejectedValue(full),
    } as any;
    await expect(
      policy({ [SettingKeys.ALLOW_PUBLISH]: 'true' }, plans).assertCanPublish(
        1,
        2,
      ),
    ).rejects.toBe(full);
    expect(plans.assertCanPublish).toHaveBeenCalledWith(2);
  });

  it('assertCanPublish throws 403 when publishing is off', async () => {
    await expect(
      policy({ [SettingKeys.ALLOW_PUBLISH]: 'false' }).assertCanPublish(1, 2),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      policy({ [SettingKeys.ALLOW_PUBLISH]: 'true' }).assertCanPublish(1, 2),
    ).resolves.toBeUndefined();
  });
});
