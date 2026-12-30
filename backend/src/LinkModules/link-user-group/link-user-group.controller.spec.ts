import { noPlansModule } from '../../plans/no-plans.testing';
import { Test, TestingModule } from '@nestjs/testing';
import { LinkUserGroupController } from './link-user-group.controller';
import { LinkUserGroupService } from './link-user-group.service';
import { AuthGuard } from '../../auth/auth.guard';
import { ActionType } from '../../enum/actions';
import { ForbiddenException } from '@nestjs/common';
import { User_UserGroupRights } from '../../enum/rights';
import { Language } from '../../utils/email/utils';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { JwtService } from '@nestjs/jwt';
import { SettingKeys } from '../../BaseEntities/setting/utils.setting';
import { NEUTRAL_EMAIL_ANSWER } from '../../auth/dto/email-request.dto';

describe('LinkUserGroupController', () => {
  let controller: LinkUserGroupController;
  let service: jest.Mocked<LinkUserGroupService>;
  let settings: Record<string, string>;
  const settingsMock = {
    get: jest.fn(async (key: string) => settings[key] ?? null),
    isAdmin: jest.fn(async () => false),
  };
  const jwtMock = { verifyAsync: jest.fn() };

  beforeEach(async () => {
    const serviceMock: Partial<jest.Mocked<LinkUserGroupService>> = {
      checkPolicies: jest.fn(),
      findAllUsersForGroup: jest.fn(),
      findALlGroupsForUser: jest.fn(),
      getAccessForUserToGroup: jest.fn(),
      createUser: jest.fn(),
      createUserGroup: jest.fn(),
      GrantAccessToUserGroup: jest.fn(),
      getHighestRightForGroup: jest.fn(),
      sendConfirmationLink: jest.fn(),
      requestConfirmationLink: jest.fn(),
      searchForUserGroup: jest.fn(),
      searchForGroups: jest.fn(),
      findUserPersonalGroup: jest.fn(),
      ChangeAccessToUserGroup: jest.fn(),
      updateGroup: jest.fn(),
      RemoveAccessToUserGroup: jest.fn(),
      removeGroupFromLinkEntity: jest.fn(),
      getUserNameWithId: jest.fn(),
      getAllUsers: jest.fn(),
      updateUserLanguage: jest.fn(),
      validateUser: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [noPlansModule],
      controllers: [LinkUserGroupController],
      providers: [
        {
          provide: LinkUserGroupService,
          useValue: serviceMock,
        },
        { provide: SettingsService, useValue: settingsMock },
        { provide: JwtService, useValue: jwtMock },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: jest.fn(() => true) })
      .compile();

    settings = {
      [SettingKeys.ALLOW_NEW_USER]: 'true',
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
    };
    settingsMock.isAdmin.mockReset().mockResolvedValue(false);
    jwtMock.verifyAsync.mockReset();
    controller = module.get<LinkUserGroupController>(LinkUserGroupController);
    service = module.get(
      LinkUserGroupService,
    ) as jest.Mocked<LinkUserGroupService>;

    service.checkPolicies.mockImplementation(
      async (_action, _userId, _groupId, cb: () => Promise<any>) => cb(),
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getAllUsersForGroup() calls checkPolicies then findAllUsersForGroup', async () => {
    const groupId = 10;
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.READ },
    };
    const users = [{ id: 1 }] as any;

    service.findAllUsersForGroup.mockResolvedValue(users);

    const result = await controller.getAllUsersForGroup(groupId as any, req);

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.READ,
      1,
      groupId,
      expect.any(Function),
    );
    expect(service.findAllUsersForGroup).toHaveBeenCalledWith(groupId);
    expect(result).toBe(users);
  });

  it('getAllGroupForUser() returns groups when userId matches token sub', async () => {
    const userId = 5;
    const req: any = {
      user: { sub: 5 },
      metadata: { action: ActionType.READ },
    };
    const groups = [{ id: 1 }] as any;

    service.findALlGroupsForUser.mockResolvedValue(groups);

    const result = await controller.getAllGroupForUser(userId as any, req);

    expect(service.findALlGroupsForUser).toHaveBeenCalledWith(userId);
    expect(result).toBe(groups);
  });

  it('getAccessToGroup() forwards to service for a group member', async () => {
    service.getHighestRightForGroup.mockResolvedValue({
      rights: User_UserGroupRights.READER,
    } as any);
    service.getAccessForUserToGroup.mockResolvedValue('access' as any);

    const result = await controller.getAccessToGroup(1 as any, 2 as any, {
      user: { sub: 9 },
    });

    expect(service.getHighestRightForGroup).toHaveBeenCalledWith(2, 9);
    expect(service.getAccessForUserToGroup).toHaveBeenCalledWith(1, 2);
    expect(result).toBe('access');
  });

  it('getAccessToGroup() refuses a caller outside the group', async () => {
    service.getHighestRightForGroup.mockResolvedValue(undefined);

    await expect(
      controller.getAccessToGroup(1 as any, 2 as any, { user: { sub: 9 } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.getAccessForUserToGroup).not.toHaveBeenCalled();
  });

  describe('createUser()', () => {
    const anonymous = { headers: {} } as any;
    const withToken = { headers: { authorization: 'Bearer tok' } } as any;
    const body = {
      mail: 'test@test.com',
      name: 'test',
      password: 'password123',
      preferredLanguage: 'fr',
    };

    it('passes only mail, name, password and language to the service', async () => {
      const created = { id: 1 } as any;
      service.createUser.mockResolvedValue(created);

      const result = await controller.createUser(
        {
          ...body,
          isEmailConfirmed: true,
          oidcCreation: true,
          _isAdmin: true,
          termsValidatedAt: new Date(),
        } as any,
        anonymous,
      );

      expect(service.createUser).toHaveBeenCalledWith({
        mail: 'test@test.com',
        name: 'test',
        password: 'password123',
        preferredLanguage: Language.FRENCH,
      });
      expect(result).toBe(created);
    });

    it('falls back to English for an unsupported language', async () => {
      await controller.createUser(
        { ...body, preferredLanguage: 'de' },
        anonymous,
      );
      expect(service.createUser).toHaveBeenCalledWith(
        expect.objectContaining({ preferredLanguage: Language.ENGLISH }),
      );
    });

    it.each([
      [SettingKeys.ALLOW_NEW_USER, 'false'],
      [SettingKeys.CLASSIC_AUTHENTICATION, 'false'],
      [SettingKeys.ALLOW_NEW_USER, undefined],
    ])('refuses sign-up when %s is %s', async (key, value) => {
      settings[key] = value as any;
      await expect(controller.createUser(body, anonymous)).rejects.toThrow(
        ForbiddenException,
      );
      expect(service.createUser).not.toHaveBeenCalled();
    });

    it('lets an admin create a user when sign-up is disabled', async () => {
      settings[SettingKeys.ALLOW_NEW_USER] = 'false';
      jwtMock.verifyAsync.mockResolvedValue({ sub: 7, isEmailConfirmed: true });
      settingsMock.isAdmin.mockResolvedValue(true);

      await controller.createUser(body, withToken);

      expect(settingsMock.isAdmin).toHaveBeenCalledWith(7);
      expect(service.createUser).toHaveBeenCalled();
    });

    it('treats a non-admin or invalid token as anonymous', async () => {
      settings[SettingKeys.ALLOW_NEW_USER] = 'false';
      jwtMock.verifyAsync.mockResolvedValue({ sub: 8, isEmailConfirmed: true });
      await expect(controller.createUser(body, withToken)).rejects.toThrow(
        ForbiddenException,
      );
      jwtMock.verifyAsync.mockRejectedValue(new Error('bad token'));
      await expect(controller.createUser(body, withToken)).rejects.toThrow(
        ForbiddenException,
      );
      expect(service.createUser).not.toHaveBeenCalled();
    });
  });

  it('createGroup() makes the caller the owner, whatever the body says', () => {
    const dto: any = { id: 55, title: 'grp', ownerId: 2, user: { id: 2 } };
    const created = { id: 1 } as any;

    service.createUserGroup.mockReturnValue(created);

    const result = controller.createGroup(dto, { user: { sub: 9 } });

    expect(service.createUserGroup).toHaveBeenCalledWith({
      title: 'grp',
      type: undefined,
      ownerId: 9,
      user: { id: 9 },
    });
    expect(result).toBe(created);
  });

  it('grantAccess() checks the caller right then calls GrantAccessToUserGroup', async () => {
    const dto: any = { user_groupId: 7, userId: 1 };
    const req: any = { user: { sub: 1 } };
    const returned = { id: 1 } as any;

    service.getHighestRightForGroup.mockResolvedValue({
      rights: User_UserGroupRights.EDITOR,
    } as any);
    service.GrantAccessToUserGroup.mockResolvedValue(returned);

    const result = await controller.grantAccess(dto, req);

    expect(service.getHighestRightForGroup).toHaveBeenCalledWith(7, 1);
    expect(service.GrantAccessToUserGroup).toHaveBeenCalledWith({
      ...dto,
      rights: User_UserGroupRights.READER,
    });
    expect(result).toBe(returned);
  });

  it('grantAccess() refuses an editor granting admin', async () => {
    service.getHighestRightForGroup.mockResolvedValue({
      rights: User_UserGroupRights.EDITOR,
    } as any);

    await expect(
      controller.grantAccess(
        { user_groupId: 7, userId: 2, rights: User_UserGroupRights.ADMIN },
        { user: { sub: 1 } },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.GrantAccessToUserGroup).not.toHaveBeenCalled();
  });

  it('resendConfirmationLink() forwards email and language and answers neutrally', () => {
    const result = controller.resendConfirmationLink({
      email: 'mail@test.com',
      language: 'fr',
    });

    expect(service.requestConfirmationLink).toHaveBeenCalledWith(
      'mail@test.com',
      'fr',
    );
    expect(result).toEqual(NEUTRAL_EMAIL_ANSWER);
  });

  it('the deprecated GET resendConfirmationLink gives the same answer', () => {
    const result = controller.resendConfirmationLinkDeprecated(
      'mail@test.com',
      'fr',
    );

    expect(service.requestConfirmationLink).toHaveBeenCalledWith(
      'mail@test.com',
      'fr',
    );
    expect(result).toEqual(NEUTRAL_EMAIL_ANSWER);
  });

  it('lookingForUser() uses service.searchForUserGroup', () => {
    service.searchForUserGroup.mockReturnValue(['u'] as any);

    const result = controller.lookingForUser('ab');

    expect(service.searchForUserGroup).toHaveBeenCalledWith('ab');
    expect(result).toEqual(['u']);
  });

  it('lookingForUserGroups() uses service.searchForGroups', () => {
    service.searchForGroups.mockReturnValue(['g'] as any);

    const result = controller.lookingForUserGroups('ab');

    expect(service.searchForGroups).toHaveBeenCalledWith('ab');
    expect(result).toEqual(['g']);
  });

  it('getUserPersonalGroup() returns group when userId matches token sub', async () => {
    const group = { id: 1 } as any;
    service.findUserPersonalGroup.mockResolvedValue(group);

    const req: any = { user: { sub: 10 } };
    const result = await controller.getUserPersonalGroup(10 as any, req);

    expect(service.findUserPersonalGroup).toHaveBeenCalledWith(10);
    expect(result).toBe(group);
  });

  it('getUserPersonalGroup() throws 403 when userId differs', () => {
    const req: any = { user: { sub: 10 } };

    expect(() => controller.getUserPersonalGroup(11 as any, req)).toThrow(
      ForbiddenException,
    );
    expect(service.findUserPersonalGroup).not.toHaveBeenCalled();
  });

  it('changeAccess() calls checkPolicies then ChangeAccessToUserGroup', async () => {
    const dto: any = { groupId: 3, userId: 2, rights: 'ADMIN' };
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.UPDATE },
    };
    const returned = { id: 1 } as any;

    service.ChangeAccessToUserGroup.mockResolvedValue(returned);

    const result = await controller.changeAccess(dto, req);

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      1,
      dto.groupId,
      expect.any(Function),
    );
    expect(service.ChangeAccessToUserGroup).toHaveBeenCalledWith(
      dto.groupId,
      dto.userId,
      dto.rights,
      1,
    );
    expect(result).toBe(returned);
  });

  it('updateGroup() calls checkPolicies then updateGroup', async () => {
    const dto: any = { id: 5, title: 'new' };
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.UPDATE },
    };
    const updated = { id: 5, title: 'new' } as any;

    service.updateGroup.mockResolvedValue(updated);

    const result = await controller.updateGroup(dto, req);

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      1,
      dto.id,
      expect.any(Function),
    );
    expect(service.updateGroup).toHaveBeenCalledWith(dto);
    expect(result).toBe(updated);
  });

  it('removeAccess() calls checkPolicies then RemoveAccessToUserGroup', async () => {
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.UPDATE },
    };
    const returned = { ok: true } as any;

    service.checkPolicies.mockImplementationOnce(
      async (_action, _userId, _groupId, cb: (link: any) => Promise<any>) =>
        cb({ rights: User_UserGroupRights.ADMIN }),
    );
    service.getHighestRightForGroup.mockResolvedValue({
      rights: User_UserGroupRights.EDITOR,
    } as any);
    service.RemoveAccessToUserGroup.mockResolvedValue(returned);

    const result = await controller.removeAccess(7 as any, 2 as any, req);

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      1,
      7,
      expect.any(Function),
    );
    expect(service.RemoveAccessToUserGroup).toHaveBeenCalledWith(7, 2);
    expect(result).toBe(returned);
  });

  it('removeAccess() refuses an editor removing an admin (403)', async () => {
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.UPDATE },
    };
    service.checkPolicies.mockImplementationOnce(
      async (_action, _userId, _groupId, cb: (link: any) => Promise<any>) =>
        cb({ rights: User_UserGroupRights.EDITOR }),
    );
    service.getHighestRightForGroup.mockResolvedValue({
      rights: User_UserGroupRights.ADMIN,
    } as any);

    await expect(
      controller.removeAccess(7 as any, 2 as any, req),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.RemoveAccessToUserGroup).not.toHaveBeenCalled();
  });

  it('remove() calls checkPolicies then removeGroupFromLinkEntity', async () => {
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.DELETE },
    };
    const returned = { removed: true } as any;

    service.removeGroupFromLinkEntity.mockResolvedValue(returned);

    const result = await controller.remove(9 as any, req);

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.DELETE,
      1,
      9,
      expect.any(Function),
    );
    expect(service.removeGroupFromLinkEntity).toHaveBeenCalledWith(9);
    expect(result).toBe(returned);
  });

  it('getUserNameWithId() forwards to service', async () => {
    service.getUserNameWithId.mockResolvedValue('John');

    const result = await controller.getUserNameWithId(3 as any);

    expect(service.getUserNameWithId).toHaveBeenCalledWith(3);
    expect(result).toBe('John');
  });

  it('getAllUsers() checks policies on personal group and returns users', async () => {
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.ADMIN },
    };
    const personalGroup = { id: 100 } as any;
    const users = [{ id: 1 }] as any;

    service.findUserPersonalGroup.mockResolvedValue(personalGroup);
    service.getAllUsers.mockResolvedValue(users);

    const result = await controller.getAllUsers(req);

    expect(service.findUserPersonalGroup).toHaveBeenCalledWith(1);
    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.ADMIN,
      1,
      personalGroup.id,
      expect.any(Function),
    );
    expect(service.getAllUsers).toHaveBeenCalled();
    expect(result).toBe(users);
  });

  it('updateUserLanguage() checks policies and calls updateUserLanguage', async () => {
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.UPDATE },
    };
    const personalGroup = { id: 100 } as any;
    const returned = { ok: true } as any;
    const dto = { preferredLanguage: Language.FRENCH } as any;

    service.findUserPersonalGroup.mockResolvedValue(personalGroup);
    service.updateUserLanguage.mockResolvedValue(returned);

    const result = await controller.updateUserLanguage(1 as any, req, dto);

    expect(service.findUserPersonalGroup).toHaveBeenCalledWith(1);
    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      1,
      personalGroup.id,
      expect.any(Function),
    );
    expect(service.updateUserLanguage).toHaveBeenCalledWith(
      1,
      dto.preferredLanguage,
    );
    expect(result).toBe(returned);
  });

  it("updateUserLanguage() refuses to change another user's language", async () => {
    const req: any = {
      user: { sub: 1 },
      metadata: { action: ActionType.UPDATE },
    };
    await expect(
      controller.updateUserLanguage(5 as any, req, {
        preferredLanguage: Language.FRENCH,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.updateUserLanguage).not.toHaveBeenCalled();
  });

  it('leavingGroup() calls RemoveAccessToUserGroup with groupId and user.sub', async () => {
    const req: any = { user: { sub: 7 } };
    const returned = { left: true } as any;

    service.RemoveAccessToUserGroup.mockResolvedValue(returned);

    const result = await controller.leavingGroup(3 as any, req);

    expect(service.RemoveAccessToUserGroup).toHaveBeenCalledWith(3, 7);
    expect(result).toBe(returned);
  });

  it('validateUserAccount() forwards to validateUser with userId and adminId', async () => {
    const req: any = { user: { sub: 9 } };
    const returned = { validated: true } as any;

    service.validateUser.mockResolvedValue(returned);

    const result = await controller.validateUserAccount(4 as any, req);

    expect(service.validateUser).toHaveBeenCalledWith(4, 9);
    expect(result).toBe(returned);
  });
});
