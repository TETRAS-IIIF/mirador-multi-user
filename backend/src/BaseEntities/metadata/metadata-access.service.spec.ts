import { ForbiddenException } from '@nestjs/common';
import { MetadataAccessService } from './metadata-access.service';
import { ObjectTypes } from '../../enum/ObjectTypes';
import { ActionType } from '../../enum/actions';
import { LinkManifestGroupService } from '../../LinkModules/link-manifest-group/link-manifest-group.service';

describe('MetadataAccessService', () => {
  const policies = {
    // Like the real services: the callback runs only when allowed, and a
    // refusal is returned, not thrown.
    checkPolicies: jest.fn(),
  };
  const moduleRef = { get: jest.fn(() => policies) };
  const access = new MetadataAccessService(moduleRef as any);

  it('uses the policies of the object type', async () => {
    policies.checkPolicies.mockImplementation(async (_a, _u, _i, cb) => cb());
    await access.check(ActionType.UPDATE, 3, ObjectTypes.MANIFEST, 7);
    expect(moduleRef.get).toHaveBeenCalledWith(LinkManifestGroupService, {
      strict: false,
    });
    expect(policies.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      3,
      7,
      expect.any(Function),
    );
  });

  it('refuses when the policy does not run the callback', async () => {
    policies.checkPolicies.mockImplementation(
      async () => new ForbiddenException('User is not allowed'),
    );
    await expect(
      access.check(ActionType.UPDATE, 3, ObjectTypes.MANIFEST, 7),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refuses an unknown object type', async () => {
    await expect(
      access.check(ActionType.READ, 3, 'nope' as ObjectTypes, 7),
    ).rejects.toThrow(/Unknown object type/);
  });
});
