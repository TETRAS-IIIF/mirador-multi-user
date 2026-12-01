import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { AuthGuard } from '../../auth/auth.guard';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { LinkUserGroupService } from '../../LinkModules/link-user-group/link-user-group.service';

describe('MediaController', () => {
  let controller: MediaController;
  let service: jest.Mocked<MediaService>;
  const links = { getHighestRightForGroup: jest.fn() };
  const request = { user: { sub: 7 } };

  beforeEach(async () => {
    const serviceMock: Partial<jest.Mocked<MediaService>> = {
      findMediasByPartialStringAndUserGroup: jest.fn(),
    };
    links.getHighestRightForGroup.mockReset();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MediaController],
      providers: [
        { provide: MediaService, useValue: serviceMock },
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

    controller = module.get(MediaController);
    service = module.get(MediaService) as jest.Mocked<MediaService>;
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('lookingForMedia() searches a group the caller belongs to', async () => {
    links.getHighestRightForGroup.mockResolvedValue({ rights: 'reader' });
    const items = [{ id: 1 }, { id: 2 }];
    service.findMediasByPartialStringAndUserGroup.mockResolvedValue(
      items as any,
    );

    const result = await controller.lookingForMedia(42 as any, 'demo', request);

    expect(links.getHighestRightForGroup).toHaveBeenCalledWith(42, 7);
    expect(service.findMediasByPartialStringAndUserGroup).toHaveBeenCalledWith(
      'demo',
      42,
    );
    expect(result).toBe(items);
  });

  it('lookingForMedia() refuses a group the caller is not in', async () => {
    links.getHighestRightForGroup.mockResolvedValue(undefined);

    await expect(
      controller.lookingForMedia(42 as any, 'demo', request),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      service.findMediasByPartialStringAndUserGroup,
    ).not.toHaveBeenCalled();
  });
});
