import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LinkUserGroup } from './entities/link-user-group.entity';
import { Brackets, Repository } from 'typeorm';
import { CreateLinkUserGroupDto } from './dto/create-link-user-group.dto';
import { UserGroupTypes } from '../../enum/user-group-types';
import { UserGroup } from '../../BaseEntities/user-group/entities/user-group.entity';
import { ITEM_RIGHTS_PRIORITY, User_UserGroupRights } from '../../enum/rights';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import { UserGroupService } from '../../BaseEntities/user-group/user-group.service';
import { UsersService } from '../../BaseEntities/users/users.service';
import { CreateUserGroupDto } from '../../BaseEntities/user-group/dto/create-user-group.dto';
import { CreateUserDto } from '../../BaseEntities/users/dto/create-user.dto';
import * as bcrypt from 'bcrypt';
import { ActionType } from '../../enum/actions';
import { EmailServerService } from '../../utils/email/email.service';
import * as process from 'process';
import { LinkMetadataFormatGroupService } from '../link-metadata-format-group/link-metadata-format-group.service';
import { dublinCoreSample } from '../../utils/metadataSample/dublinCoreSample';
import { UpdateUserGroupDto } from './dto/update-user-group.dto';
import { Language } from '../../utils/email/utils';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { SettingKeys } from '../../BaseEntities/setting/utils.setting';
import { assertPasswordPolicy } from '../../auth/password-policy';

/** Fields a new account is created from; everything else is server-set. */
export interface NewUser {
  mail: string;
  name: string;
  password: string;
  preferredLanguage: Language;
  /** Set only by the OIDC login flow: the provider has checked the email. */
  oidcCreation?: boolean;
}

@Injectable()
export class LinkUserGroupService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(LinkUserGroup)
    private readonly linkUserGroupRepository: Repository<LinkUserGroup>,
    private readonly groupService: UserGroupService,
    private readonly userService: UsersService,
    private readonly emailService: EmailServerService,
    private readonly metadataFormatGroupService: LinkMetadataFormatGroupService,
    private readonly settingService: SettingsService,
  ) {}

  async create(linkUserGroupDto: CreateLinkUserGroupDto) {
    try {
      const userToLink = await this.userService.findOne(
        linkUserGroupDto.userId,
      );
      const groupToLink = await this.groupService.findOne(
        linkUserGroupDto.user_groupId,
      );
      const linkGroup = this.linkUserGroupRepository.create({
        user: userToLink,
        user_group: groupToLink,
        rights: linkUserGroupDto.rights
          ? linkUserGroupDto.rights
          : User_UserGroupRights.READER,
      });
      return await this.linkUserGroupRepository.upsert(linkGroup, {
        conflictPaths: ['user_group', 'user'],
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating the linkUserGroup',
        error,
      );
    }
  }

  async findOne(LinkUserGroupId: number) {
    try {
      return await this.linkUserGroupRepository.findOneBy({
        id: LinkUserGroupId,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `error while looking for linkUserGroupRepository ${LinkUserGroupId}`,
        error,
      );
    }
  }

  async getUserNameWithId(userId: number) {
    try {
      const user = await this.userService.findOne(userId);
      return user.name;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `error while looking for user with id : ${userId}`,
        error,
      );
    }
  }

  async removeGroupFromLinkEntity(groupId: number) {
    try {
      const linkUserGroups = await this.findAllUsersForGroup(groupId);
      for (const linkUserGroup of linkUserGroups) {
        await this.RemoveAccessToUserGroup(groupId, linkUserGroup.user.id);
      }
      return await this.groupService.remove(groupId);
    } catch (error) {
      this.logger.error(error.message, error.stack);

      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error);
    }
  }

  /**
   * Creates a user, its personal group and default metadata format. Only the
   * fields of `newUser` are stored: the email confirmation flag is decided
   * here (confirmed for OIDC accounts, or by `UsersService.create` when no
   * SMTP server is configured), never taken from a request body.
   */
  async createUser(newUser: NewUser) {
    // OIDC accounts get an empty password that can never be used to log in.
    if (!newUser.oidcCreation) {
      assertPasswordPolicy(newUser.password, newUser.mail);
    }
    try {
      const salt = await bcrypt.genSalt();
      const userToSave: CreateUserDto = {
        mail: newUser.mail,
        name: newUser.name,
        password: await bcrypt.hash(newUser.password, salt),
        preferredLanguage: newUser.preferredLanguage,
        isEmailConfirmed: newUser.oidcCreation === true,
        Projects: undefined,
      };
      const savedUser = await this.userService.create(userToSave);

      const userPersonalGroup = await this.groupService.create({
        title: savedUser.name,
        ownerId: savedUser.id,
        user: savedUser,
        type: UserGroupTypes.PERSONAL,
      });

      await this.create({
        rights: User_UserGroupRights.ADMIN,
        userId: savedUser.id,
        user_groupId: userPersonalGroup.id,
      });

      if (!Boolean(process.env.SMTP_DOMAIN)) {
        return savedUser;
      }
      await this.metadataFormatGroupService.createMetadataFormat({
        title: 'Dublin Core',
        creatorId: savedUser.id,
        metadata: dublinCoreSample,
      });
      if (!newUser.oidcCreation) {
        await this.sendConfirmationLink(
          savedUser.mail,
          savedUser.preferredLanguage,
        );
      }

      const BUSINESS_ALERT_ACTIVATED = await this.settingService.get(
        SettingKeys.BUSINESS_ALERT_ACTIVATED,
      );

      if (BUSINESS_ALERT_ACTIVATED == 'true') {
        const currentDate = new Date();
        const formattedDate = currentDate.toLocaleString();
        await this.emailService.sendMail({
          subject: `New user created at ${formattedDate}`,
          to: process.env.ADMIN_MAIL,
          text: `A new user has been created: ${savedUser.name} (${savedUser.mail}), at ${formattedDate}`,
          body: `
      <p>A new user has been created.</p>
      <ul>
        <li><strong>Name:</strong> ${savedUser.name}</li>
        <li><strong>Email:</strong> ${savedUser.mail}</li>
        <li><strong>User ID:</strong> ${savedUser.id}</li>
        <li><strong>Date:</strong> ${formattedDate}</li>
      </ul>
    `,
        });
      }
      return savedUser;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error.status === 409) {
        this.logger.warn(error.message);
        throw new ConflictException('User creation failed', error.message);
      } else if (error instanceof HttpException) {
        throw error;
      } else {
        this.logger.error(error.message, error.stack);
        throw new InternalServerErrorException(
          'An error occurred while creating the user',
        );
      }
    }
  }

  public async sendConfirmationLink(email: string, language: string) {
    try {
      const user = await this.userService.findOneByMail(email);
      if (user.isEmailConfirmed && user.termsValidatedAt) {
        throw new BadRequestException('Email and terms already confirmed');
      }
      return await this.emailService.sendConfirmationEmail({
        to: user.mail,
        subject: 'Account creation',
        userName: user.name,
        language: language,
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while resending the user mail',
      );
    }
  }

  /**
   * Public "resend the confirmation mail" request. Always resolves without
   * telling whether the address belongs to an account: the lookup and the
   * mail run in the background, and failures are only logged.
   */
  requestConfirmationLink(email: unknown, language: unknown): void {
    if (typeof email !== 'string' || email.length === 0) {
      return;
    }
    const lang = typeof language === 'string' ? language : Language.ENGLISH;
    void this.resendConfirmationLinkIfNeeded(email, lang).catch((error) =>
      this.logger.error(error.message, error.stack),
    );
  }

  private async resendConfirmationLinkIfNeeded(
    email: string,
    language: string,
  ) {
    const user = await this.userService.findOneByMail(email);
    if (!user || (user.isEmailConfirmed && user.termsValidatedAt)) {
      return;
    }
    await this.emailService.sendConfirmationEmail({
      to: user.mail,
      subject: 'Account creation',
      userName: user.name,
      language,
    });
  }

  async createUserGroup(
    createUserGroupDto: CreateUserGroupDto,
  ): Promise<UserGroup> {
    try {
      const userGroup = await this.groupService.create({
        ...createUserGroupDto,
        type: UserGroupTypes.MULTI_USER,
      });
      await this.create({
        rights: User_UserGroupRights.ADMIN,
        userId: createUserGroupDto.user.id,
        user_groupId: userGroup.id,
      });

      return userGroup;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating userGroup',
        error,
      );
    }
  }

  async createUserPersonalGroup(
    createUserGroupDto: CreateUserGroupDto,
  ): Promise<UserGroup> {
    try {
      const groupToCreate = {
        ...createUserGroupDto,
        type: UserGroupTypes.PERSONAL,
      };

      const userPersonalGroup = await this.groupService.create(groupToCreate);

      await this.create({
        rights: User_UserGroupRights.ADMIN,
        userId: createUserGroupDto.user.id,
        user_groupId: userPersonalGroup.id,
      });

      return userPersonalGroup;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating userGroup',
        error,
      );
    }
  }

  async getAccessForUserToGroup(userId: number, groupId: number) {
    try {
      return await this.linkUserGroupRepository.findOne({
        where: { user: { id: userId }, user_group: { id: groupId } },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred when trying to get Access for user id : ${userId} to group id : ${groupId}`,
        error,
      );
    }
  }

  async GrantAccessToUserGroup(createUserGroupDto: CreateLinkUserGroupDto) {
    try {
      const userToLink = await this.userService.findOne(
        createUserGroupDto.userId,
      );
      if (!userToLink) {
        throw new NotFoundException(
          `User with id ${createUserGroupDto.userId} not found`,
        );
      }
      const groupToLink = await this.groupService.findOne(
        createUserGroupDto.user_groupId,
      );
      if (!groupToLink) {
        throw new NotFoundException(
          `Group with id ${createUserGroupDto.user_groupId} not found`,
        );
      }
      const linkUserToUserGroup = this.linkUserGroupRepository.create({
        user: userToLink,
        user_group: groupToLink,
        rights: createUserGroupDto.rights
          ? createUserGroupDto.rights
          : User_UserGroupRights.READER,
      });
      await this.linkUserGroupRepository.upsert(linkUserToUserGroup, {
        conflictPaths: ['rights', 'user', 'user_group'],
      });
      return linkUserToUserGroup;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `Granting access to userId : ${createUserGroupDto.user_groupId} to group with id ${createUserGroupDto.user_groupId} failed`,
        error,
      );
    }
  }

  async updateGroup(updateUserGroupDto: UpdateUserGroupDto) {
    try {
      return await this.groupService.updateGroup(updateUserGroupDto);
    } catch (error) {
      console.error(
        `Error updating group with id : ${updateUserGroupDto.id}`,
        error,
      );
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `Error updating group with id : ${updateUserGroupDto.id}.`,
        error,
      );
    }
  }

  async ChangeAccessToUserGroup(
    groupId: number,
    userId: number,
    rights: User_UserGroupRights,
    requestUserId: number,
  ) {
    try {
      const userRightOnGroup = await this.getHighestRightForGroup(
        groupId,
        requestUserId,
      );

      const userToUpdateRights = await this.getHighestRightForGroup(
        groupId,
        userId,
      );

      if (
        ITEM_RIGHTS_PRIORITY[userRightOnGroup.rights] <
          ITEM_RIGHTS_PRIORITY[userToUpdateRights.rights] ||
        ITEM_RIGHTS_PRIORITY[userRightOnGroup.rights] <
          ITEM_RIGHTS_PRIORITY[rights]
      ) {
        throw new ForbiddenException(
          'You cannot modify a user with higher privileges.',
        );
      }
      const linkGroup = await this.linkUserGroupRepository.findOne({
        where: {
          user_group: { type: UserGroupTypes.MULTI_USER, id: groupId },
          user: { id: userId },
        },
        relations: { user: true, user_group: true },
      });

      if (linkGroup.user_group.ownerId === userId) {
        throw new ForbiddenException("You can't change owner rights");
      }
      if (!linkGroup) {
        throw new NotFoundException(`User group with id ${groupId} not found.`);
      }

      linkGroup.rights = rights;

      await this.linkUserGroupRepository.upsert(linkGroup, {
        conflictPaths: ['user', 'user_group'],
      });

      return linkGroup;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof ForbiddenException) {
        throw new ForbiddenException(
          'You cannot modify a user with higher privileges.',
        );
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `Updating access for userId ${userId} to group ${groupId} failed.`,
        error,
      );
    }
  }

  async RemoveAccessToUserGroup(groupId: number, userId: number) {
    try {
      const linkGroupToDelete = await this.linkUserGroupRepository.findOne({
        where: { user: { id: userId }, user_group: { id: groupId } },
      });

      if (!linkGroupToDelete) {
        throw new NotFoundException(
          `No link found between user id: ${userId} and group id: ${groupId}`,
        );
      }

      return await this.linkUserGroupRepository.delete(linkGroupToDelete.id);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `Error while removing link between user id: ${userId} and group id: ${groupId}`,
      );
    }
  }

  async findAllUsersForGroup(groupId: number) {
    try {
      const usersInGroup = await this.linkUserGroupRepository.find({
        where: { user_group: { id: groupId } },
        relations: { user: true, user_group: true },
      });

      return await Promise.all(
        usersInGroup.map(async (userGroup) => {
          const personalOwnerGroup =
            await this.groupService.findUserPersonalGroup(userGroup.user.id);
          return { ...userGroup, personalOwnerGroupId: personalOwnerGroup.id };
        }),
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while trying to find users for this group ${groupId}`,
        error,
      );
    }
  }

  async findALlGroupsForUser(userId) {
    try {
      const allUserGroups = await this.linkUserGroupRepository.find({
        where: { user: { id: userId } },
        relations: { user_group: true },
      });

      const groupsToReturn = [];

      for (const group of allUserGroups) {
        groupsToReturn.push({
          ...group.user_group,
          rights: group.rights,
          shared: Number(group.user_group.ownerId) !== Number(userId),
        });
      }
      return groupsToReturn;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while trying to find groups for this user id : ${userId}`,
        error,
      );
    }
  }

  async searchForUserGroup(userPartialString: string) {
    try {
      const toReturn = await this.linkUserGroupRepository
        .createQueryBuilder('linkUserGroup')
        .innerJoinAndSelect('linkUserGroup.user', 'user')
        .innerJoinAndSelect('linkUserGroup.user_group', 'userGroup')
        .select([
          'linkUserGroup.id',
          'linkUserGroup.rights',
          'userGroup.id',
          'user.id',
          'user.name',
        ])
        .where('userGroup.type = :type', { type: UserGroupTypes.PERSONAL })
        .andWhere(
          new Brackets((qb) => {
            qb.where('user.name LIKE :userPartialString', {
              userPartialString: `%${userPartialString}%`,
            });
          }),
        )
        .limit(3)
        .getMany();

      return toReturn;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while trying to search for user group with partial title',
        error,
      );
    }
  }

  async searchForGroups(partialGroupName: string) {
    try {
      const query = this.linkUserGroupRepository
        .createQueryBuilder('linkUserGroup')
        .leftJoinAndSelect('linkUserGroup.user_group', 'userGroup')
        .select([
          'linkUserGroup.id',
          'linkUserGroup.rights',
          'userGroup.id',
          'userGroup.title',
          'userGroup.type',
        ])
        .where('LOWER(userGroup.title) LIKE LOWER(:partialString)', {
          partialString: `%${partialGroupName.toLowerCase()}%`,
        })
        .take(3);

      return await query.getMany();
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while searching for : ${partialGroupName}`,
        error,
      );
    }
  }

  async findUserPersonalGroup(userId: number): Promise<UserGroup> {
    try {
      const personnalLinkUserGroup = await this.linkUserGroupRepository
        .createQueryBuilder('linkUserGroup')
        .innerJoinAndSelect('linkUserGroup.user', 'user')
        .innerJoinAndSelect('linkUserGroup.user_group', 'group')
        .where('user.id = :userId', { userId })
        .andWhere('group.type = :type', { type: UserGroupTypes.PERSONAL })
        .getOne();
      if (!personnalLinkUserGroup) {
        throw new Error(`No personal group found for user id: ${userId}`);
      }

      return personnalLinkUserGroup.user_group;
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while trying to find the personal group for user id: ${userId}. Error: ${error.message}`,
      );
    }
  }

  async deleteLinkUserGroup(linkUserGroupId: number) {
    try {
      return await this.linkUserGroupRepository.delete(linkUserGroupId);
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while removing linkUserGroup with id ${linkUserGroupId}`,
        error,
      );
    }
  }

  async getHighestRightForGroup(groupId: number, userId: number) {
    const linkEntities = await this.linkUserGroupRepository.find({
      where: {
        user_group: { id: groupId },
        user: { id: userId },
      },
      relations: { user: true, user_group: true },
    });

    if (linkEntities.length === 0) {
      return;
    }
    return linkEntities.reduce((prev, current) => {
      const prevRight = ITEM_RIGHTS_PRIORITY[prev.rights] || 0;
      const currentRight = ITEM_RIGHTS_PRIORITY[current.rights] || 0;
      return currentRight > prevRight ? current : prev;
    });
  }

  async getAllUsers() {
    try {
      return await this.userService.findAllUsers();
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while retrieving all users',
      );
    }
  }

  async checkPolicies(
    action: string,
    userId: number,
    groupId: number,
    callback: (linkEntity: LinkUserGroup) => any,
  ) {
    try {
      const linkEntity = await this.getHighestRightForGroup(groupId, userId);
      if (!linkEntity) {
        throw new ForbiddenException(
          'User does not have access to this userGroup or the userGroup does not exist',
        );
      }
      switch (action) {
        case ActionType.READ:
          if (
            [
              User_UserGroupRights.READER,
              User_UserGroupRights.ADMIN,
              User_UserGroupRights.EDITOR,
            ].includes(linkEntity.rights)
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.UPDATE:
          if (
            [User_UserGroupRights.ADMIN, User_UserGroupRights.EDITOR].includes(
              linkEntity.rights,
            )
          ) {
            return callback(linkEntity);
          }
          break;
        case ActionType.DELETE:
          if (linkEntity.rights === User_UserGroupRights.ADMIN) {
            return callback(linkEntity);
          }
          break;
        case ActionType.ADMIN:
          if (linkEntity.user._isAdmin) {
            return callback(linkEntity);
          }
          break;
        default:
          throw new InternalServerErrorException('Invalid action');
      }
      throw new ForbiddenException('User is not allowed to do this action');
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(`an error occurred`, error);
    }
  }

  async updateUserLanguage(userId: number, preferredLanguage: Language) {
    try {
      return await this.userService.updatePreferredLanguage(
        userId,
        preferredLanguage,
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException();
    }
  }

  async validateUser(userToValidateId: number, requestUserId: number) {
    try {
      const requestUser = await this.userService.findOne(requestUserId);
      if (!requestUser._isAdmin) {
        throw new UnauthorizedException('You are not allowed to do this.');
      }
      return await this.userService.updateUser(userToValidateId, {
        isEmailConfirmed: true,
        termsValidatedAt: new Date(),
      });
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        this.logger.error(error.message, error.stack);
        throw new UnauthorizedException('You are not allowed to do this.');
      }
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException();
    }
  }
}
