import { ForbiddenException, Injectable } from '@nestjs/common';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';

export const PUBLISH_DISABLED_MESSAGE =
  'Publishing is disabled on this instance';

/**
 * Who may publish a project as a snapshot, and whether Explore is on.
 *
 * Today only the instance switch (`ALLOW_PUBLISH`) is checked. Plan quotas
 * and moderation plug into `canPublish` later, in that order.
 */
@Injectable()
export class PublishPolicyService {
  constructor(private readonly settingsService: SettingsService) {}

  /** The instance switch: publishing is on only when the setting is 'true'. */
  async isPublishAllowed(): Promise<boolean> {
    return (
      (await this.settingsService.get(SettingKeys.ALLOW_PUBLISH)) === 'true'
    );
  }

  /** Explore needs publishing: it is off whenever `ALLOW_PUBLISH` is off. */
  async isExploreEnabled(): Promise<boolean> {
    if (!(await this.isPublishAllowed())) return false;
    return (
      (await this.settingsService.get(SettingKeys.EXPLORE_ENABLED)) === 'true'
    );
  }

  /**
   * Whether this user may create or update a snapshot of this project. The
   * caller has already checked the user's rights on the project.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async canPublish(_userId: number, _projectId: number): Promise<boolean> {
    return this.isPublishAllowed();
  }

  /** Throws 403 when `canPublish` says no. */
  async assertCanPublish(userId: number, projectId: number): Promise<void> {
    if (!(await this.canPublish(userId, projectId))) {
      throw new ForbiddenException(PUBLISH_DISABLED_MESSAGE);
    }
  }
}
