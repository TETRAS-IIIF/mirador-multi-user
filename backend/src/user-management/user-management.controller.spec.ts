import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UserManagementController } from './user-management.controller';
import { UserManagementService } from './user-management.service';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { UsersService } from '../BaseEntities/users/users.service';
import { AuthService } from '../auth/auth.service';
import { EmailServerService } from '../utils/email/email.service';

describe('UserManagementController DELETE /user-management/delete/:userId', () => {
  const ADMIN = 1;
  const ALICE = 7;
  const BOB = 9;
  let deleteUserProcess: jest.Mock;
  let controller: UserManagementController;

  beforeEach(() => {
    deleteUserProcess = jest.fn().mockResolvedValue({ deleted: true });
    const settings = {
      isAdmin: jest.fn(async (id: number) => id === ADMIN),
    } as unknown as SettingsService;
    controller = new UserManagementController(
      { deleteUserProcess } as unknown as UserManagementService,
      settings,
      {} as UsersService,
      {} as AuthService,
      {} as EmailServerService,
    );
  });

  const as = (sub: number) => ({ user: { sub } });

  it('lets a user delete their own account', async () => {
    await expect(controller.removeAccess(ALICE, as(ALICE))).resolves.toEqual({
      deleted: true,
    });
    expect(deleteUserProcess).toHaveBeenCalledTimes(1);
    expect(deleteUserProcess).toHaveBeenCalledWith(ALICE);
  });

  it("refuses another user's id with 403 and deletes nobody (not even the caller)", async () => {
    await expect(
      controller.removeAccess(BOB, as(ALICE)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(deleteUserProcess).not.toHaveBeenCalled();
  });

  it('lets an admin delete another user, and only that user', async () => {
    await controller.removeAccess(BOB, as(ADMIN));
    expect(deleteUserProcess).toHaveBeenCalledTimes(1);
    expect(deleteUserProcess).toHaveBeenCalledWith(BOB);
  });

  it('compares ids as numbers (sub may come as a string)', async () => {
    await controller.removeAccess(ALICE, { user: { sub: String(ALICE) } });
    expect(deleteUserProcess).toHaveBeenCalledWith(ALICE);
  });
});

describe('UserManagementController admin users list', () => {
  const ADMIN = 1;
  const ALICE = 7;
  const as = (sub: number) => ({ user: { sub } });
  let users: {
    findAdminUsersPage: jest.Mock;
    findAdminUsers: jest.Mock;
  };
  let controller: UserManagementController;

  beforeEach(() => {
    users = {
      findAdminUsersPage: jest.fn(async () => ({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
      })),
      findAdminUsers: jest.fn(async () => [
        { id: 3, mail: '=cmd@example.org', name: 'Eve "E"', projectCount: 2 },
      ]),
    };
    controller = new UserManagementController(
      {} as UserManagementService,
      {
        isAdmin: jest.fn(async (id: number) => id === ADMIN),
      } as unknown as SettingsService,
      users as unknown as UsersService,
      {} as AuthService,
      {} as EmailServerService,
    );
  });

  it('refuses the list and the export to a non-admin with 403', async () => {
    await expect(controller.listUsers({}, as(ALICE))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(controller.exportUsers({}, as(ALICE))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(users.findAdminUsersPage).not.toHaveBeenCalled();
    expect(users.findAdminUsers).not.toHaveBeenCalled();
  });

  it('passes the parsed query to the service', async () => {
    await controller.listUsers(
      { search: ' ann ', sort: 'projectCount', order: 'desc', page: '2' },
      as(ADMIN),
    );
    expect(users.findAdminUsersPage).toHaveBeenCalledWith({
      search: 'ann',
      filter: 'all',
      sort: 'projectCount',
      order: 'DESC',
      page: 2,
      pageSize: 25,
    });
  });

  it('exports CSV with formulas neutralized and quotes doubled', async () => {
    const csv = await controller.exportUsers({}, as(ADMIN));
    const [header, row] = csv.split('\r\n');
    expect(header.startsWith('id,mail,name,')).toBe(true);
    expect(row).toContain(`"'=cmd@example.org"`);
    expect(row).toContain('"Eve ""E"""');
  });
});

describe('UserManagementController admin actions on one user', () => {
  const ADMIN = 1;
  const ALICE = 7;
  const OTHER_ADMIN = 2;
  const NEWCOMER = 8;
  const as = (sub: number) => ({ user: { sub } });
  const accounts: Record<number, object> = {
    [ADMIN]: { id: ADMIN, _isAdmin: true },
    [OTHER_ADMIN]: { id: OTHER_ADMIN, _isAdmin: true },
    [ALICE]: {
      id: ALICE,
      mail: 'alice@example.org',
      name: 'alice',
      isEmailConfirmed: true,
      termsValidatedAt: new Date(),
      preferredLanguage: 'fr',
    },
    [NEWCOMER]: {
      id: NEWCOMER,
      mail: 'new@example.org',
      name: 'new',
      isEmailConfirmed: false,
      termsValidatedAt: null,
      preferredLanguage: 'en',
    },
  };
  let users: Record<string, jest.Mock>;
  let auth: { sendResetLinkIfAccountExists: jest.Mock };
  let email: { sendConfirmationEmail: jest.Mock };
  let controller: UserManagementController;

  beforeEach(() => {
    users = {
      findOne: jest.fn(async (id: number) => accounts[id] ?? null),
      findAdminUserDetail: jest.fn(async (id: number) =>
        accounts[id] ? { user: accounts[id] } : null,
      ),
      setSuspended: jest.fn(async () => undefined),
    };
    auth = { sendResetLinkIfAccountExists: jest.fn(async () => undefined) };
    email = { sendConfirmationEmail: jest.fn(async () => 'sent') };
    controller = new UserManagementController(
      {} as UserManagementService,
      {
        isAdmin: jest.fn(async (id: number) => id === ADMIN),
      } as unknown as SettingsService,
      users as unknown as UsersService,
      auth as unknown as AuthService,
      email as unknown as EmailServerService,
    );
  });

  it('refuses every action to a non-admin with 403, and does nothing', async () => {
    for (const call of [
      () => controller.getUser(ALICE, as(ALICE)),
      () => controller.suspendUser(NEWCOMER, as(ALICE)),
      () => controller.reactivateUser(NEWCOMER, as(ALICE)),
      () => controller.resendConfirmation(NEWCOMER, as(ALICE)),
      () => controller.sendPasswordReset(NEWCOMER, as(ALICE)),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(users.setSuspended).not.toHaveBeenCalled();
    expect(auth.sendResetLinkIfAccountExists).not.toHaveBeenCalled();
    expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown user', async () => {
    for (const call of [
      () => controller.getUser(404, as(ADMIN)),
      () => controller.suspendUser(404, as(ADMIN)),
      () => controller.reactivateUser(404, as(ADMIN)),
      () => controller.resendConfirmation(404, as(ADMIN)),
      () => controller.sendPasswordReset(404, as(ADMIN)),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('suspends and reactivates a user', async () => {
    await controller.suspendUser(ALICE, as(ADMIN));
    expect(users.setSuspended).toHaveBeenLastCalledWith(ALICE, true);
    await controller.reactivateUser(ALICE, as(ADMIN));
    expect(users.setSuspended).toHaveBeenLastCalledWith(ALICE, false);
  });

  it('refuses to suspend an admin, the caller included (409)', async () => {
    for (const id of [ADMIN, OTHER_ADMIN]) {
      await expect(
        controller.suspendUser(id, as(ADMIN)),
      ).rejects.toBeInstanceOf(ConflictException);
    }
    expect(users.setSuspended).not.toHaveBeenCalled();
  });

  it('resends the confirmation mail in the user language, only if still needed', async () => {
    await controller.resendConfirmation(NEWCOMER, as(ADMIN));
    expect(email.sendConfirmationEmail).toHaveBeenCalledWith({
      to: 'new@example.org',
      purpose: 'signUp',
      userName: 'new',
      language: 'en',
    });
    await expect(
      controller.resendConfirmation(ALICE, as(ADMIN)),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('sends a password reset link to the user mail', async () => {
    await controller.sendPasswordReset(ALICE, as(ADMIN));
    expect(auth.sendResetLinkIfAccountExists).toHaveBeenCalledWith(
      'alice@example.org',
    );
  });
});
