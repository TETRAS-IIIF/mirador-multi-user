import { ForbiddenException } from '@nestjs/common';
import { UserManagementController } from './user-management.controller';
import { UserManagementService } from './user-management.service';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { UsersService } from '../BaseEntities/users/users.service';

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
