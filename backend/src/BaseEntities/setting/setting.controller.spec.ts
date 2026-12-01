import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';

import { SettingsController } from './setting.controller';
import { SettingsService } from './setting.service';
import { SetSettingDto } from './dto/setSetting.dto';
import { AuthGuard } from '../../auth/auth.guard';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

describe('SettingsController', () => {
  let controller: SettingsController;
  let service: jest.Mocked<SettingsService>;

  beforeEach(async () => {
    const serviceMock: Partial<jest.Mocked<SettingsService>> = {
      getAll: jest.fn(),
      getPublic: jest.fn(),
      isAdmin: jest.fn(),
      set: jest.fn(),
      getLogs: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SettingsController],
      providers: [
        {
          provide: SettingsService,
          useValue: serviceMock,
        },
        {
          provide: JwtService,
          useValue: {
            verifyAsync: jest.fn(),
            signAsync: jest.fn(),
          },
        },
        {
          provide: Reflector,
          useValue: {
            get: jest.fn(),
            getAllAndOverride: jest.fn(),
            getAllAndMerge: jest.fn(),
          },
        },
        {
          provide: AuthGuard,
          useValue: { canActivate: jest.fn(() => true) },
        },
      ],
    }).compile();

    controller = module.get(SettingsController);
    service = module.get(SettingsService) as jest.Mocked<SettingsService>;
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getSetting() returns only the public settings', async () => {
    const settings = {
      mutableSettings: [{ key: 'ALLOW_NEW_USER', value: 'true' }],
      unMutableSettings: [['INSTANCE_NAME', 'MMU']],
    };
    service.getPublic.mockResolvedValue(settings as any);

    const result = await controller.getSetting();

    expect(service.getPublic).toHaveBeenCalled();
    expect(service.getAll).not.toHaveBeenCalled();
    expect(result).toBe(settings);
  });

  it('getAdminSettings() returns every setting to an admin', async () => {
    const settings = { mutableSettings: [], unMutableSettings: [] };
    service.isAdmin.mockResolvedValue(true);
    service.getAll.mockResolvedValue(settings as any);

    const result = await controller.getAdminSettings({ user: { sub: 1 } });

    expect(service.isAdmin).toHaveBeenCalledWith(1);
    expect(result).toBe(settings);
  });

  it('getAdminSettings() refuses a non-admin', async () => {
    service.isAdmin.mockResolvedValue(false);

    await expect(
      controller.getAdminSettings({ user: { sub: 2 } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.getAll).not.toHaveBeenCalled();
  });

  it('setSetting() updates setting when user is admin', async () => {
    const body: SetSettingDto = { key: 'LOG_LEVEL', value: 'info' } as any;
    const req = { user: { sub: 1 } } as any;

    service.isAdmin.mockResolvedValue(true);
    service.set.mockResolvedValue(undefined);

    const result = await controller.setSetting(body, req);

    expect(service.isAdmin).toHaveBeenCalledWith(1);
    expect(service.set).toHaveBeenCalledWith('LOG_LEVEL', 'info');
    expect(result).toEqual({ message: 'Setting updated successfully' });
  });

  it('setSetting() throws 403 and changes nothing when user is not admin', async () => {
    const body: SetSettingDto = { key: 'LOG_LEVEL', value: 'info' } as any;
    const req = { user: { sub: 2 } } as any;

    service.isAdmin.mockResolvedValue(false);

    await expect(controller.setSetting(body, req)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(service.isAdmin).toHaveBeenCalledWith(2);
    expect(service.set).not.toHaveBeenCalled();
  });

  it('getLogs() returns logs when user is admin', async () => {
    const req = { user: { sub: 1 } } as any;
    const logs = ['log1', 'log2'];

    service.isAdmin.mockResolvedValue(true);
    service.getLogs.mockResolvedValue(logs as any);

    const result = await controller.getLogs(req);

    expect(service.isAdmin).toHaveBeenCalledWith(1);
    expect(service.getLogs).toHaveBeenCalled();
    expect(result).toBe(logs);
  });

  it('getLogs() throws 403 when user is not admin', async () => {
    const req = { user: { sub: 2 } } as any;

    service.isAdmin.mockResolvedValue(false);

    await expect(controller.getLogs(req)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(service.isAdmin).toHaveBeenCalledWith(2);
    expect(service.getLogs).not.toHaveBeenCalled();
  });
});
