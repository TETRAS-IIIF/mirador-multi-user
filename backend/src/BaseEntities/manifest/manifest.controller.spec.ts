import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { ManifestController } from './manifest.controller';
import { ManifestService } from './manifest.service';
import { AuthGuard } from '../../auth/auth.guard';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { LinkUserGroupService } from '../../LinkModules/link-user-group/link-user-group.service';

describe('ManifestController', () => {
  let controller: ManifestController;
  let service: jest.Mocked<ManifestService>;
  const links = { getHighestRightForGroup: jest.fn() };
  const request = { user: { sub: 7 } };

  beforeEach(async () => {
    const serviceMock: Partial<jest.Mocked<ManifestService>> = {
      findManifestsByPartialStringAndUserGroup: jest.fn(),
    };
    links.getHighestRightForGroup.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ManifestController],
      providers: [
        { provide: ManifestService, useValue: serviceMock },
        { provide: LinkUserGroupService, useValue: links },
        // deps of AuthGuard so Nest can instantiate it
        {
          provide: JwtService,
          useValue: { verifyAsync: jest.fn(), signAsync: jest.fn() },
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

    controller = module.get(ManifestController);
    service = module.get(ManifestService) as jest.Mocked<ManifestService>;
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('lookingForManifest() searches a group the caller belongs to', async () => {
    links.getHighestRightForGroup.mockResolvedValue({ rights: 'reader' });
    const items = [{ id: 1 }, { id: 2 }];
    service.findManifestsByPartialStringAndUserGroup.mockResolvedValue(
      items as any,
    );

    const result = await controller.lookingForManifest(
      42 as any,
      'demo',
      request,
    );

    expect(links.getHighestRightForGroup).toHaveBeenCalledWith(42, 7);
    expect(
      service.findManifestsByPartialStringAndUserGroup,
    ).toHaveBeenCalledWith('demo', 42);
    expect(result).toBe(items);
  });

  it('lookingForManifest() refuses a group the caller is not in', async () => {
    links.getHighestRightForGroup.mockResolvedValue(undefined);

    await expect(
      controller.lookingForManifest(42 as any, 'demo', request),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      service.findManifestsByPartialStringAndUserGroup,
    ).not.toHaveBeenCalled();
  });
});
