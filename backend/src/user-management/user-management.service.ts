import { UsersService } from '../BaseEntities/users/users.service';
import {
  HttpException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { ProjectService } from '../BaseEntities/project/project.service';
import { LinkGroupProjectService } from '../LinkModules/link-group-project/link-group-project.service';
import { LinkManifestGroupService } from '../LinkModules/link-manifest-group/link-manifest-group.service';
import { ManifestService } from '../BaseEntities/manifest/manifest.service';
import { MediaService } from '../BaseEntities/media/media.service';
import { LinkMediaGroupService } from '../LinkModules/link-media-group/link-media-group.service';
import { UserGroupService } from '../BaseEntities/user-group/user-group.service';
import { LinkUserGroup } from '../LinkModules/link-user-group/entities/link-user-group.entity';
import { Repository } from 'typeorm';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { InjectRepository } from '@nestjs/typeorm';
import { clientCredentialsGrant } from 'openid-client';
import { discoverOidcClient } from '../auth/oidc-client';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';
import { EmailServerService } from '../utils/email/email.service';
import { adminUserNotification } from '../utils/email/templates/adminNotification';
import { PaymentsService } from '../billing/payments.service';

@Injectable()
export class UserManagementService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(LinkUserGroup)
    private readonly linkUserGroupRepository: Repository<LinkUserGroup>,
    private readonly userService: UsersService,
    private readonly projectService: ProjectService,
    private readonly linkGroupProjectService: LinkGroupProjectService,
    private readonly linkManifestGroup: LinkManifestGroupService,
    private readonly manifestService: ManifestService,
    private readonly mediaService: MediaService,
    private readonly linkMediaGroupService: LinkMediaGroupService,
    private readonly groupService: UserGroupService,
    private readonly settingService: SettingsService,
    private readonly emailService: EmailServerService,
    private readonly payments: PaymentsService,
  ) {}

  async deleteUserProcess(userId: number) {
    try {
      const user = await this.userService.findOne(userId);
      // First: if Stripe doesn't answer, nothing is deleted yet.
      await this.payments.cancelBeforeDeletion(userId);
      const projectsOwned = await this.projectService.findProjectOwned(userId);
      for (const project of projectsOwned) {
        const linkedGroups =
          await this.linkGroupProjectService.getProjectRelations(project.id);
        if (linkedGroups.length === 1) {
          await this.linkGroupProjectService.deleteProject(project.id);
        }
      }
      const manifestOwned =
        await this.manifestService.findOwnedManifests(userId);
      for (const manifest of manifestOwned) {
        await this.linkManifestGroup.removeManifest(manifest.id);
      }

      const mediaOwned = await this.mediaService.findOwnedMedia(userId);
      for (const media of mediaOwned) {
        await this.linkMediaGroupService.removeMedia(media.id);
      }
      const userOwnedGroups =
        await this.groupService.findAllOwnedGroups(userId);
      for (const group of userOwnedGroups) {
        await this.groupService.remove(group.id);
      }
      const shouldDeleteOIDC = await this.settingService.get(
        SettingKeys.DELETE_OIDC_ACCOUNT_ON_ACCOUNT_DELETE,
      );
      if (shouldDeleteOIDC) {
        await this.deleteOidcAccount(user.mail);
      }
      const deletedUser = await this.userService.deleteUser(userId);
      const BUSINESS_ALERT_ACTIVATED = await this.settingService.get(
        SettingKeys.BUSINESS_ALERT_ACTIVATED,
      );
      if (BUSINESS_ALERT_ACTIVATED == 'true') {
        await this.emailService.sendMail({
          to: process.env.ADMIN_MAIL,
          ...adminUserNotification('deleted', user),
        });
      }
      return deletedUser;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  private async deleteOidcAccount(userEmail: string) {
    try {
      this.logger.warn(`Attempting to delete OIDC account for: ${userEmail}`);
      const issuerUrl = process.env.OIDC_ISSUER;
      if (!issuerUrl) {
        throw new Error('OIDC_ISSUER is not defined');
      }

      const client = await discoverOidcClient(issuerUrl);

      this.logger.warn(`OIDC client: ${process.env.OIDC_CLIENT_ID}`);

      const tokenSet = await clientCredentialsGrant(client);

      if (!tokenSet.access_token) {
        throw new Error('No access token returned by OIDC provider');
      }

      this.logger.warn(
        `Admin token obtained (expires in ${tokenSet.expires_in}s)`,
      );

      const issuerString: string = client.serverMetadata().issuer;

      const realmMatch = issuerString.match(/\/realms\/([^/]+)$/);
      if (!realmMatch) {
        throw new Error(
          `Unable to determine realm from issuer: ${issuerString}`,
        );
      }
      const realm = realmMatch[1];

      const adminBaseUrl = issuerString
        .replace(/\/realms\/[^/]+$/, '')
        .replace(/\/$/, '');

      const searchUrl =
        `${adminBaseUrl}/admin/realms/${realm}/users` +
        `?email=${encodeURIComponent(userEmail)}&exact=true`;

      const usersResponse = await fetch(searchUrl, {
        headers: {
          Authorization: `Bearer ${tokenSet.access_token}`,
          'Content-Type': 'application/json',
        },
      });

      if (!usersResponse.ok) {
        const errorText = await usersResponse.text();
        this.logger.warn(
          `Failed to search OIDC user: ${usersResponse.status} - ${errorText}`,
        );
        return;
      }

      const users = await usersResponse.json();

      if (!Array.isArray(users) || users.length === 0) {
        this.logger.warn(`No OIDC account found for email: ${userEmail}`);
        return;
      }
      const oidcUserId = users[0].id;

      const deleteUrl = `${adminBaseUrl}/admin/realms/${realm}/users/${oidcUserId}`;

      const deleteResponse = await fetch(deleteUrl, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${tokenSet.access_token}`,
        },
      });

      if (deleteResponse.status !== 204) {
        const errorText = await deleteResponse.text();
        this.logger.warn(
          `Failed to delete OIDC account: ${deleteResponse.status} - ${errorText}`,
        );
      }
    } catch (error: any) {
      this.logger.warn(
        `Error deleting OIDC account for ${userEmail}: ${error.message}`,
      );
      this.logger.warn(error.stack);
    }
  }
}
