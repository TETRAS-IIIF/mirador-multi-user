import { ForbiddenException } from '@nestjs/common';
import { PublishPolicyService } from './publish-policy.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';

describe('PublishPolicyService', () => {
  const policy = (values: Partial<Record<SettingKeys, string | null>>) =>
    new PublishPolicyService({
      get: async (key: SettingKeys) => values[key] ?? null,
    } as any);

  it.each([
    ['true', true],
    ['false', false],
    [null, false],
    ['TRUE', false],
  ])('ALLOW_PUBLISH=%p allows publishing: %p', async (value, expected) => {
    const p = policy({ [SettingKeys.ALLOW_PUBLISH]: value });
    expect(await p.isPublishAllowed()).toBe(expected);
    expect(await p.canPublish(1, 2)).toBe(expected);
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

  it('assertCanPublish throws 403 when publishing is off', async () => {
    await expect(
      policy({ [SettingKeys.ALLOW_PUBLISH]: 'false' }).assertCanPublish(1, 2),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      policy({ [SettingKeys.ALLOW_PUBLISH]: 'true' }).assertCanPublish(1, 2),
    ).resolves.toBeUndefined();
  });
});
