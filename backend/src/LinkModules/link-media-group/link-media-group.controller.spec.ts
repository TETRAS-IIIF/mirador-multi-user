jest.mock('../../auth/auth.guard', () => ({
  AuthGuard: class {
    canActivate() {
      return true;
    }
  },
}));

jest.mock('./link-media-group.service', () => {
  class LinkMediaGroupServiceMock {
    createMedia = jest.fn();
    getAllMediasForUser = jest.fn();
    getAllMediaGroup = jest.fn();
    checkPolicies = jest.fn();
    removeMedia = jest.fn();
    trashMedia = jest.fn();
    restoreMedia = jest.fn();
    updateMedia = jest.fn();
    updateMediaGroupRelation = jest.fn();
    addMediaToGroup = jest.fn();
    removeAccessToMedia = jest.fn();
    removeAccessAs = jest.fn();
    removeMediaFromUser = jest.fn();
  }

  return { LinkMediaGroupService: LinkMediaGroupServiceMock };
});

jest.mock('../../utils/Custom_pipes/sharp.pipe', () => ({
  SharpPipeInterceptor: class {
    intercept(_context, next) {
      return next.handle();
    }
  },
}));

jest.mock('../../utils/Custom_pipes/media-link.pipe', () => ({
  MediaLinkInterceptor: class {
    intercept(_context, next) {
      return next.handle();
    }
  },
}));

jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs');
  return {
    ...actualFs,
    mkdirSync: jest.fn(),
    rmSync: jest.fn(),
  };
});

import { noPlansModule } from '../../plans/no-plans.testing';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MediaGroupRights } from '../../enum/rights';

import { LinkMediaGroupController } from './link-media-group.controller';
import { LinkMediaGroupService } from './link-media-group.service';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { AuthGuard } from '../../auth/auth.guard';
import { UpdateMediaDto } from '../../BaseEntities/media/dto/update-media.dto';
import { UpdateMediaGroupRelationDto } from './dto/updateMediaGroupRelationDto';
import { AddMediaToGroupDto } from './dto/addMediaToGroupDto';
import { resolveReuploadTarget } from './media-reupload.interceptor';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ActionType } from '../../enum/actions';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';

describe('LinkMediaGroupController', () => {
  let controller: LinkMediaGroupController;
  let service: jest.Mocked<LinkMediaGroupService>;
  const links = {
    getHighestRightForGroup: jest.fn(),
    findUserPersonalGroup: jest.fn(),
  };

  beforeEach(async () => {
    const serviceMock: Partial<jest.Mocked<LinkMediaGroupService>> = {
      createMedia: jest.fn(),
      getAllMediasForUser: jest.fn(),
      getAllMediaGroup: jest.fn(),
      checkPolicies: jest.fn(),
      removeMedia: jest.fn(),
      trashMedia: jest.fn(),
      restoreMedia: jest.fn(),
      updateMedia: jest.fn(),
      updateMediaGroupRelation: jest.fn(),
      addMediaToGroup: jest.fn(),
      getHighestRightForMedia: jest.fn(),
      removeAccessToMedia: jest.fn(),
      removeAccessAs: jest.fn(),
      removeMediaFromUser: jest.fn(),
    };

    const settingsMock: Partial<jest.Mocked<SettingsService>> = {
      get: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [noPlansModule],
      controllers: [LinkMediaGroupController],
      providers: [
        {
          provide: LinkMediaGroupService,
          useValue: serviceMock,
        },
        {
          provide: SettingsService,
          useValue: settingsMock,
        },
        { provide: LinkUserGroupService, useValue: links },
        // Stub AuthGuard so Nest doesn't try to build the real one
        {
          provide: AuthGuard,
          useValue: { canActivate: jest.fn(() => true) },
        },
      ],
    }).compile();

    controller = module.get(LinkMediaGroupController);
    service = module.get(
      LinkMediaGroupService,
    ) as jest.Mocked<LinkMediaGroupService>;

    links.getHighestRightForGroup.mockReset();
    links.findUserPersonalGroup.mockReset();
    links.getHighestRightForGroup.mockResolvedValue({
      rights: 'admin',
      user_group: { id: 1, title: 'team' },
    });

    // Default: checkPolicies just executes the callback and returns its result
    service.checkPolicies.mockImplementation(
      async (_action, _userId, _mediaId, cb: () => Promise<any>) => cb(),
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // The type and size of the file are checked before the handler runs, by
  // the multer interceptor (see test/media-upload.e2e-spec.ts).
  it('uploadSingleFile() rejects a request without a file', async () => {
    const body = { user_group: JSON.stringify({ id: 1 }) } as any;

    await expect(
      controller.uploadSingleFile(undefined, body, {} as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(service.createMedia).not.toHaveBeenCalled();
  });

  it('uploadSingleFile() creates the media from the stored file', async () => {
    const file = {
      size: 512 * 1024,
      originalname: 'image.png',
      filename: 'image.png',
    } as any;
    const body = {
      user_group: JSON.stringify({ id: 1 }),
      description: undefined,
      idCreator: 123,
    } as any;
    const req = {
      generatedHash: 'hash123',
      fileType: 'image',
      user: { sub: 7 },
    } as any;

    const created = { id: 42 };
    service.createMedia.mockResolvedValue(created as any);

    const result = await controller.uploadSingleFile(file, body, req);

    expect(service.createMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'image.png',
        description: 'your media description',
        user_group: { id: 1, title: 'team' },
        path: 'image.png',
        hash: 'hash123',
        idCreator: 7,
      }),
    );
    expect(links.getHighestRightForGroup).toHaveBeenCalledWith(1, 7);
    expect(result).toBe(created);
  });

  it('uploadSingleFile() refuses a group the caller cannot edit and drops the file', async () => {
    links.getHighestRightForGroup.mockResolvedValue({
      rights: 'reader',
      user_group: { id: 1 },
    });
    const file = { size: 10, originalname: 'a.png', filename: 'a.png' } as any;
    const body = { user_group: JSON.stringify({ id: 1 }) } as any;
    const req = { generatedHash: 'abc123', user: { sub: 7 } } as any;

    await expect(
      controller.uploadSingleFile(file, body, req),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.createMedia).not.toHaveBeenCalled();
    expect(fs.rmSync).toHaveBeenCalledWith(
      expect.stringContaining('abc123'),
      expect.anything(),
    );
  });

  it('uploadSingleFile() defaults to the personal group', async () => {
    links.findUserPersonalGroup.mockResolvedValue({ id: 3, title: 'me' });
    const file = { size: 10, originalname: 'a.png', filename: 'a.png' } as any;
    const req = { generatedHash: 'abc', user: { sub: 7 } } as any;

    await controller.uploadSingleFile(file, {} as any, req);

    expect(links.findUserPersonalGroup).toHaveBeenCalledWith(7);
    expect(service.createMedia).toHaveBeenCalledWith(
      expect.objectContaining({ user_group: { id: 3, title: 'me' } }),
    );
  });

  it('reuploadFile() moves the upload over the file resolved from the media row', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-reupload-'));
    const target = path.join(dir, 'image.png');
    const temp = path.join(dir, '.reupload-tmp');
    fs.writeFileSync(target, 'old');
    fs.writeFileSync(temp, 'new');

    await expect(
      controller.reuploadFile({ path: temp } as any, {
        reuploadTarget: { dir, file: target },
      }),
    ).resolves.toBeUndefined();

    expect(fs.readFileSync(target, 'utf-8')).toBe('new');
    expect(fs.existsSync(temp)).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('resolveReuploadTarget()', () => {
    const root = path.resolve('/srv/upload');

    it('resolves a plain hash and file name inside the upload folder', () => {
      expect(
        resolveReuploadTarget('abc123', 'image.png', '/srv/upload'),
      ).toEqual({
        dir: path.join(root, 'abc123'),
        file: path.join(root, 'abc123', 'image.png'),
      });
    });

    it.each([
      ['..', 'image.png'],
      ['../etc', 'passwd'],
      ['abc/def', 'image.png'],
      ['abc123', '../other/image.png'],
      ['abc123', 'sub/image.png'],
      ['abc123', '..'],
      ['abc123', '.'],
      ['', 'image.png'],
      ['abc123', null],
    ])('refuses hash %p with file name %p', (hash, fileName) => {
      expect(() =>
        resolveReuploadTarget(hash as any, fileName as any, '/srv/upload'),
      ).toThrow(BadRequestException);
    });
  });

  it('getUserMedias() forwards user.sub to service', async () => {
    const req = { user: { sub: 10 } } as any;
    const medias = [{ id: 1 }];
    service.getAllMediasForUser.mockResolvedValue(medias as any);

    const result = await controller.getUserMedias(req);

    expect(service.getAllMediasForUser).toHaveBeenCalledWith(10);
    expect(result).toBe(medias);
  });

  it('getMediaById() forwards mediaId to service', async () => {
    const mediaId = 5;
    const groups = [{ id: 1 }];
    service.getAllMediaGroup.mockResolvedValue(groups as any);

    service.getHighestRightForMedia.mockResolvedValue({
      rights: MediaGroupRights.READER,
    } as any);

    const result = await controller.getMediaById(mediaId as any, {
      user: { sub: 3 },
    });

    expect(service.getHighestRightForMedia).toHaveBeenCalledWith(3, mediaId);
    expect(service.getAllMediaGroup).toHaveBeenCalledWith(mediaId);
    expect(result).toBe(groups);
  });

  it('getMediaById() refuses a user with no rights on the media', async () => {
    service.getHighestRightForMedia.mockResolvedValue(null);

    await expect(
      controller.getMediaById(5 as any, { user: { sub: 3 } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.getAllMediaGroup).not.toHaveBeenCalled();
  });

  it('deleteMedia() moves the media to the trash through checkPolicies', async () => {
    const mediaId = 7;
    const req = {
      user: { sub: 1 },
      metadata: { action: ActionType.DELETE },
    } as any;
    const trashed = { status: 200 };
    service.trashMedia.mockResolvedValue(trashed as any);

    const result = await controller.deleteMedia(mediaId as any, req);

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.DELETE,
      1,
      mediaId,
      expect.any(Function),
    );
    expect(service.trashMedia).toHaveBeenCalledWith(mediaId);
    expect(service.removeMedia).not.toHaveBeenCalled();
    expect(result).toBe(trashed);
  });

  it('restoreMedia() needs the delete right, media in the trash included', async () => {
    const restored = { id: 7 };
    service.restoreMedia.mockResolvedValue(restored as any);

    const result = await controller.restoreMedia(
      7 as any,
      {
        user: { sub: 1 },
      } as any,
    );

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.DELETE,
      1,
      7,
      expect.any(Function),
      { withDeleted: true },
    );
    expect(service.restoreMedia).toHaveBeenCalledWith(7);
    expect(result).toBe(restored);
  });

  it('updateMedia() passes through checkPolicies and updateMedia', async () => {
    const dto: UpdateMediaDto = { id: 3 } as any;
    const req = {
      user: { sub: 2 },
      metadata: { action: ActionType.UPDATE },
    } as any;
    const updated = { id: 3, title: 'updated' };
    service.updateMedia.mockResolvedValue(updated as any);

    const result = await controller.updateMedia(dto, req);

    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      2,
      dto.id,
      expect.any(Function),
    );
    expect(service.updateMedia).toHaveBeenCalledWith(dto);
    expect(result).toBe(updated);
  });

  it('updateMediaGroupRelation() lets the service check rights on the link', async () => {
    const body: UpdateMediaGroupRelationDto = {
      mediaId: 9,
      userGroupId: 4,
      rights: 'ADMIN' as any,
    };
    const req = {
      user: { sub: 3 },
      metadata: { action: ActionType.UPDATE },
    } as any;
    const updated = { ok: true };
    service.updateMediaGroupRelation.mockResolvedValue(updated as any);

    const result = await controller.updateMediaGroupRelation(body, req);

    expect(service.updateMediaGroupRelation).toHaveBeenCalledWith(
      body.mediaId,
      body.userGroupId,
      body.rights,
      3,
    );
    expect(result).toBe(updated);
  });

  it('addMediaToGroup() forwards dto when the caller may share', async () => {
    const dto: AddMediaToGroupDto = {
      mediasId: [1],
      userGroupId: 2,
      rights: MediaGroupRights.EDITOR,
    };
    const list = [{ id: 1 }];
    service.getHighestRightForMedia.mockResolvedValue({
      rights: MediaGroupRights.EDITOR,
    } as any);
    service.addMediaToGroup.mockResolvedValue(list as any);

    const result = await controller.addMediaToGroup(dto, {
      user: { sub: 5 },
    });

    expect(service.getHighestRightForMedia).toHaveBeenCalledWith(5, 1);
    expect(service.addMediaToGroup).toHaveBeenCalledWith(dto);
    expect(result).toBe(list);
  });

  it('addMediaToGroup() refuses rights above the caller', async () => {
    service.getHighestRightForMedia.mockResolvedValue({
      rights: MediaGroupRights.EDITOR,
    } as any);

    await expect(
      controller.addMediaToGroup(
        { mediasId: [1], userGroupId: 2, rights: MediaGroupRights.ADMIN },
        { user: { sub: 5 } },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.addMediaToGroup).not.toHaveBeenCalled();
  });

  it.each([
    ['reader', MediaGroupRights.READER],
    ['no', null],
  ])(
    'addMediaToGroup() refuses the whole list when the caller has %s rights on the second media',
    async (_label, secondRights) => {
      service.getHighestRightForMedia.mockImplementation(async (_user, id) =>
        id === 1
          ? ({ rights: MediaGroupRights.ADMIN } as any)
          : secondRights && ({ rights: secondRights } as any),
      );

      await expect(
        controller.addMediaToGroup(
          { mediasId: [1, 2], userGroupId: 2, rights: MediaGroupRights.READER },
          { user: { sub: 5 } },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(service.getHighestRightForMedia).toHaveBeenCalledWith(5, 2);
      expect(service.addMediaToGroup).not.toHaveBeenCalled();
    },
  );

  it('deleteMediaById() removes the link on behalf of the caller', async () => {
    const mediaId = 8;
    const groupId = 4;
    const req = {
      user: { sub: 5 },
      metadata: { action: ActionType.UPDATE },
    } as any;
    const removed = { done: true };
    service.removeAccessAs.mockResolvedValue(removed as any);

    const result = await controller.deleteMediaById(
      mediaId as any,
      groupId as any,
      req,
    );

    expect(service.removeAccessAs).toHaveBeenCalledWith(mediaId, groupId, 5);
    expect(result).toBe(removed);
  });

  it('removeMediaFromUser() forwards mediaId and user.sub', async () => {
    const mediaId = 11;
    const req = { user: { sub: 6 } } as any;
    const resVal = { removed: true };

    service.removeMediaFromUser.mockResolvedValue(resVal as any);

    const result = await controller.removeMediaFromUser(mediaId as any, req);

    expect(service.removeMediaFromUser).toHaveBeenCalledWith(mediaId, 6);
    expect(result).toBe(resVal);
  });
});
