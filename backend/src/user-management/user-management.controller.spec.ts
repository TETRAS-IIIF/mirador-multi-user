import { ForbiddenException } from '@nestjs/common';
import { UserManagementController } from './user-management.controller';
import { UserManagementService } from './user-management.service';
import { SettingsService } from '../BaseEntities/setting/setting.service';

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
