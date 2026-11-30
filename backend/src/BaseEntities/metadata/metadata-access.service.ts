import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ObjectTypes } from '../../enum/ObjectTypes';
import { ActionType } from '../../enum/actions';
import { LinkManifestGroupService } from '../../LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkGroupProjectService } from '../../LinkModules/link-group-project/link-group-project.service';
import { LinkMediaGroupService } from '../../LinkModules/link-media-group/link-media-group.service';
import { LinkUserGroupService } from '../../LinkModules/link-user-group/link-user-group.service';

type PolicyService = {
  checkPolicies(
    action: string,
    userId: number,
    objectId: number,
    callback: () => unknown,
  ): Promise<unknown>;
};

/**
 * Rights on the object a metadata record belongs to: reading needs READ,
 * writing needs UPDATE on that manifest, project, media or group. The
 * services are resolved lazily (ModuleRef): the link modules import the
 * metadata module, so importing them back would be circular.
 */
@Injectable()
export class MetadataAccessService {
  constructor(private readonly moduleRef: ModuleRef) {}

  private policies(objectType: ObjectTypes): PolicyService {
    const token = {
      [ObjectTypes.MANIFEST]: LinkManifestGroupService,
      [ObjectTypes.PROJECT]: LinkGroupProjectService,
      [ObjectTypes.MEDIA]: LinkMediaGroupService,
      [ObjectTypes.GROUP]: LinkUserGroupService,
    }[objectType];
    if (!token) {
      throw new BadRequestException(`Unknown object type ${objectType}`);
    }
    return this.moduleRef.get<PolicyService>(token as never, {
      strict: false,
    });
  }

  async check(
    action: ActionType.READ | ActionType.UPDATE,
    userId: number,
    objectType: ObjectTypes,
    objectId: number,
  ): Promise<void> {
    let allowed = false;
    // checkPolicies runs the callback only when allowed (and returns,
    // rather than throws, a ForbiddenException otherwise).
    await this.policies(objectType).checkPolicies(
      action,
      userId,
      Number(objectId),
      () => {
        allowed = true;
      },
    );
    if (!allowed) {
      throw new ForbiddenException(
        `You may not ${action === ActionType.READ ? 'read' : 'edit'} the metadata of this ${objectType}.`,
      );
    }
  }
}
