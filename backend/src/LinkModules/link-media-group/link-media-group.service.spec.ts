import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { LinkMediaGroupService } from './link-media-group.service';
import { LinkMediaGroup } from './entities/link-media-group.entity';
import { UserGroupService } from '../../BaseEntities/user-group/user-group.service';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import { MediaService } from '../../BaseEntities/media/media.service';
import { MediaGroupRights } from '../../enum/rights';
import { ActionType } from '../../enum/actions';

describe('LinkMediaGroupService', () => {
  let service: LinkMediaGroupService;
  let repo: jest.Mocked<Repository<LinkMediaGroup>>;
  let groups: jest.Mocked<UserGroupService>;

  beforeEach(async () => {
    const repoMock: Partial<jest.Mocked<Repository<LinkMediaGroup>>> = {
      create: jest.fn(),
      upsert: jest.fn(),
      find: jest.fn(),
      delete: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn(),
    };

    const userGroupServiceMock: Partial<jest.Mocked<UserGroupService>> = {
      findUserGroupById: jest.fn(),
      findUserPersonalGroup: jest.fn(),
    };

    const linkUserGroupServiceMock: Partial<jest.Mocked<LinkUserGroupService>> =
      {
        findALlGroupsForUser: jest.fn(),
      };

    const mediaServiceMock: Partial<jest.Mocked<MediaService>> = {
      create: jest.fn(),
      findOne: jest.fn(),
      remove: jest.fn(),
      update: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LinkMediaGroupService,
        {
          provide: getRepositoryToken(LinkMediaGroup),
          useValue: repoMock,
        },
        {
          provide: UserGroupService,
          useValue: userGroupServiceMock,
        },
        {
          provide: LinkUserGroupService,
          useValue: linkUserGroupServiceMock,
        },
        {
          provide: MediaService,
          useValue: mediaServiceMock,
        },
      ],
    }).compile();

    service = module.get<LinkMediaGroupService>(LinkMediaGroupService);
    repo = module.get(getRepositoryToken(LinkMediaGroup)) as jest.Mocked<
      Repository<LinkMediaGroup>
    >;
    groups = module.get(UserGroupService);
  });

  const { READER, EDITOR, ADMIN } = MediaGroupRights;
  const callerHas = (rights: MediaGroupRights | null) =>
    jest
      .spyOn(service, 'getHighestRightForMedia')
      .mockResolvedValue(rights ? ({ rights } as LinkMediaGroup) : null);

  describe('checkPolicies', () => {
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
    ])(
      '%s with media rights %s: allowed=%s',
      async (action, rights, allowed) => {
        const highest = callerHas(rights);
        const callback = jest.fn().mockResolvedValue('ok');

        const result = service.checkPolicies(action, 1, 9, callback);

        if (allowed) {
          await expect(result).resolves.toBe('ok');
          expect(callback).toHaveBeenCalledTimes(1);
        } else {
          await expect(result).rejects.toBeInstanceOf(ForbiddenException);
          expect(callback).not.toHaveBeenCalled();
        }
        expect(highest).toHaveBeenCalledWith(1, 9);
      },
    );

    it('answers 403 to a user without access to the media', async () => {
      callerHas(null);
      const callback = jest.fn();
      await expect(
        service.checkPolicies(ActionType.READ, 1, 9, callback),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe('updateMediaGroupRelation', () => {
    const targetHas = (rights: MediaGroupRights) => {
      const link = { id: 3, rights } as LinkMediaGroup;
      repo.findOne.mockResolvedValue(link);
      repo.save.mockImplementation(async (l) => l as LinkMediaGroup);
      return link;
    };

    it.each([
      [EDITOR, READER, EDITOR],
      [ADMIN, EDITOR, ADMIN],
      [ADMIN, ADMIN, READER],
    ])(
      'lets a caller with %s rights change a %s link to %s',
      async (caller, current, next) => {
        callerHas(caller);
        const link = targetHas(current);

        await service.updateMediaGroupRelation(9, 4, next, 1);

        expect(repo.findOne).toHaveBeenCalledWith({
          where: { media: { id: 9 }, user_group: { id: 4 } },
        });
        expect(repo.save).toHaveBeenCalledWith({ ...link, rights: next });
      },
    );

    it.each([
      ['a reader', READER, READER, READER],
      ['no access', null, READER, READER],
      ['an editor promoting to admin', EDITOR, READER, ADMIN],
      ['an editor changing an admin', EDITOR, ADMIN, READER],
    ])(
      'refuses %s with 403 and saves nothing',
      async (_label, caller, current, next) => {
        callerHas(caller);
        targetHas(current);

        await expect(
          service.updateMediaGroupRelation(9, 4, next, 1),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(repo.save).not.toHaveBeenCalled();
      },
    );

    it('answers 404 when the group has no access to the media', async () => {
      callerHas(ADMIN);
      repo.findOne.mockResolvedValue(null);
      await expect(
        service.updateMediaGroupRelation(9, 4, READER, 1),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.save).not.toHaveBeenCalled();
    });
  });

  describe('removeAccessAs', () => {
    beforeEach(() => {
      groups.findUserPersonalGroup.mockResolvedValue({ id: 50 } as any);
      repo.delete.mockResolvedValue({ affected: 1, raw: [] });
    });

    const targetHas = (rights: MediaGroupRights) =>
      repo.findOne.mockResolvedValue({ id: 3, rights } as LinkMediaGroup);

    it('lets a reader remove their own personal group', async () => {
      callerHas(READER);
      targetHas(READER);

      await service.removeAccessAs(9, 50, 1);

      expect(repo.delete).toHaveBeenCalledWith({
        media: { id: 9 },
        user_group: { id: 50 },
      });
    });

    it.each([
      [EDITOR, READER],
      [EDITOR, EDITOR],
      [ADMIN, ADMIN],
    ])(
      "lets a caller with %s rights remove another group's %s link",
      async (caller, linkRights) => {
        callerHas(caller);
        targetHas(linkRights);

        await service.removeAccessAs(9, 4, 1);

        expect(repo.delete).toHaveBeenCalledWith({
          media: { id: 9 },
          user_group: { id: 4 },
        });
      },
    );

    it.each([
      ['a reader', READER, READER],
      ['a user without access', null, READER],
      ['an editor targeting an admin link', EDITOR, ADMIN],
    ])(
      "refuses %s with 403 when removing another group's access",
      async (_label, caller, linkRights) => {
        callerHas(caller);
        targetHas(linkRights);

        await expect(service.removeAccessAs(9, 4, 1)).rejects.toBeInstanceOf(
          ForbiddenException,
        );
        expect(repo.delete).not.toHaveBeenCalled();
      },
    );

    it('answers 403, not 404, to a reader asking about an unknown link', async () => {
      callerHas(READER);
      repo.findOne.mockResolvedValue(null);
      await expect(service.removeAccessAs(9, 4, 1)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('answers 404 when the group has no access to the media', async () => {
      callerHas(ADMIN);
      repo.findOne.mockResolvedValue(null);
      await expect(service.removeAccessAs(9, 4, 1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.delete).not.toHaveBeenCalled();
    });
  });
});
