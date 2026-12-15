import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { LinkUserGroupService } from './link-user-group.service';
import { LinkUserGroup } from './entities/link-user-group.entity';
import { UserGroupService } from '../../BaseEntities/user-group/user-group.service';
import { UsersService } from '../../BaseEntities/users/users.service';
import { EmailServerService } from '../../utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../link-metadata-format-group/link-metadata-format-group.service';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ActionType } from '../../enum/actions';
import { User_UserGroupRights } from '../../enum/rights';
import { Language } from '../../utils/email/utils';
import { User } from '../../BaseEntities/users/entities/user.entity';

describe('LinkUserGroupService', () => {
  let service: LinkUserGroupService;
  let users: jest.Mocked<UsersService>;
  let email: jest.Mocked<EmailServerService>;
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  beforeEach(async () => {
    const repoMock: Partial<jest.Mocked<Repository<LinkUserGroup>>> = {
      create: jest.fn(),
      upsert: jest.fn(),
      findOneBy: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
      delete: jest.fn(),
      createQueryBuilder: jest.fn() as any,
    };

    const userGroupServiceMock: Partial<jest.Mocked<UserGroupService>> = {
      findOne: jest.fn(),
      create: jest.fn(),
      remove: jest.fn(),
      findUserPersonalGroup: jest.fn(),
      updateGroup: jest.fn(),
    };

    const usersServiceMock: Partial<jest.Mocked<UsersService>> = {
      findOne: jest.fn(),
      findOneByMail: jest.fn(),
      create: jest.fn(),
      findAllUsers: jest.fn(),
      findAllUsersWithContentCounts: jest.fn(),
      updateUser: jest.fn(),
      updatePreferredLanguage: jest.fn(),
    };

    const emailServiceMock: Partial<jest.Mocked<EmailServerService>> = {
      sendConfirmationEmail: jest.fn(),
      sendResetPasswordLink: jest.fn() as any,
      sendInternalServerErrorNotification: jest.fn() as any,
      sendMail: jest.fn(),
    };

    const linkMetadataFormatGroupServiceMock: Partial<
      jest.Mocked<LinkMetadataFormatGroupService>
    > = {
      createMetadataFormat: jest.fn(),
      getMetadataFormatForUser: jest.fn(),
    };

    const settingsServiceMock: Partial<jest.Mocked<SettingsService>> = {
      get: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LinkUserGroupService,
        {
          provide: getRepositoryToken(LinkUserGroup),
          useValue: repoMock,
        },
        {
          provide: UserGroupService,
          useValue: userGroupServiceMock,
        },
        {
          provide: UsersService,
          useValue: usersServiceMock,
        },
        {
          provide: EmailServerService,
          useValue: emailServiceMock,
        },
        {
          provide: LinkMetadataFormatGroupService,
          useValue: linkMetadataFormatGroupServiceMock,
        },
        {
          provide: SettingsService,
          useValue: settingsServiceMock,
        },
      ],
    }).compile();

    service = module.get(LinkUserGroupService);
    users = module.get(UsersService);
    email = module.get(EmailServerService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createUser: password policy', () => {
    const newUser = {
      mail: 'new.user@example.org',
      name: 'new',
      preferredLanguage: Language.ENGLISH,
    };

    it.each([
      ['too short', 'short-pass'],
      ['over 72 bytes', 'x'.repeat(73)],
      ['equal to the email', 'New.User@example.org'],
    ])('refuses a password %s with 400', async (_case, password) => {
      await expect(
        service.createUser({ ...newUser, password }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(users.create).not.toHaveBeenCalled();
    });

    it('does not apply the policy to accounts created by OIDC login', async () => {
      users.create.mockRejectedValue(new Error('stop here'));
      await expect(
        service.createUser({ ...newUser, password: '', oidcCreation: true }),
      ).rejects.not.toBeInstanceOf(BadRequestException);
      expect(users.create).toHaveBeenCalled();
    });
  });

  describe('requestConfirmationLink', () => {
    it('mails an unconfirmed account', async () => {
      users.findOneByMail.mockResolvedValue({
        mail: 'a@b.c',
        name: 'a',
        isEmailConfirmed: false,
      } as User);
      expect(service.requestConfirmationLink('a@b.c', 'fr')).toBeUndefined();
      await flush();
      expect(email.sendConfirmationEmail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'a@b.c', language: 'fr' }),
      );
    });

    it('silently does nothing for an unknown email', async () => {
      users.findOneByMail.mockResolvedValue(null);
      expect(() =>
        service.requestConfirmationLink('x@y.z', 'en'),
      ).not.toThrow();
      await flush();
      expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
    });

    it('silently does nothing for a confirmed account', async () => {
      users.findOneByMail.mockResolvedValue({
        mail: 'a@b.c',
        isEmailConfirmed: true,
        termsValidatedAt: new Date(),
      } as User);
      service.requestConfirmationLink('a@b.c', 'en');
      await flush();
      expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
    });

    it('swallows a mail failure', async () => {
      users.findOneByMail.mockResolvedValue({ mail: 'a@b.c' } as User);
      email.sendConfirmationEmail.mockRejectedValue(new Error('SMTP down'));
      expect(() =>
        service.requestConfirmationLink('a@b.c', 'en'),
      ).not.toThrow();
      await flush();
    });
  });

  describe('checkPolicies', () => {
    const { READER, EDITOR, ADMIN } = User_UserGroupRights;
    const callerHas = (rights: User_UserGroupRights, isAdmin = false) =>
      jest.spyOn(service, 'getHighestRightForGroup').mockResolvedValue({
        rights,
        user: { _isAdmin: isAdmin },
      } as unknown as LinkUserGroup);

    it.each([
      [ActionType.READ, READER, true],
      [ActionType.READ, EDITOR, true],
      [ActionType.READ, ADMIN, true],
      [ActionType.UPDATE, READER, false],
      [ActionType.UPDATE, EDITOR, true],
      [ActionType.UPDATE, ADMIN, true],
      [ActionType.DELETE, READER, false],
      [ActionType.DELETE, EDITOR, false],
      [ActionType.DELETE, ADMIN, true],
      [ActionType.ADMIN, READER, false],
      [ActionType.ADMIN, EDITOR, false],
      [ActionType.ADMIN, ADMIN, false],
    ])(
      '%s with group rights %s: allowed=%s',
      async (action, rights, allowed) => {
        const link = callerHas(rights);
        const callback = jest.fn().mockResolvedValue('done');

        const result = service.checkPolicies(action, 1, 2, callback);

        if (allowed) {
          await expect(result).resolves.toBe('done');
          expect(callback).toHaveBeenCalledTimes(1);
        } else {
          await expect(result).rejects.toBeInstanceOf(ForbiddenException);
          expect(callback).not.toHaveBeenCalled();
        }
        expect(link).toHaveBeenCalledWith(2, 1);
      },
    );

    it.each([READER, EDITOR, ADMIN])(
      'allows the ADMIN action to a platform admin whatever the group rights (%s)',
      async (rights) => {
        callerHas(rights, true);
        const callback = jest.fn().mockResolvedValue('done');
        await expect(
          service.checkPolicies(ActionType.ADMIN, 1, 2, callback),
        ).resolves.toBe('done');
      },
    );

    it('answers 403 to a user outside the group', async () => {
      jest.spyOn(service, 'getHighestRightForGroup').mockResolvedValue(null);
      const callback = jest.fn();
      await expect(
        service.checkPolicies(ActionType.READ, 1, 2, callback),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(callback).not.toHaveBeenCalled();
    });
  });
});
