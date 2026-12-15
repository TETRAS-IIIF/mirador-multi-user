import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { SnapshotModeration } from '../../BaseEntities/snapshot/entities/snapshot-moderation.enum';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common';
import { Repository } from 'typeorm';

import { LinkGroupProjectService } from './link-group-project.service';
import { LinkGroupProject } from './entities/link-group-project.entity';
import { ProjectService } from '../../BaseEntities/project/project.service';
import { UserGroupService } from '../../BaseEntities/user-group/user-group.service';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import { SnapshotService } from '../../BaseEntities/snapshot/snapshot.service';
import { AnnotationPageService } from '../../BaseEntities/annotation-page/annotation-page.service';
import { MetadataService } from '../../BaseEntities/metadata/metadata.service';
import { GroupProjectRights } from '../../enum/rights';
import { ActionType } from '../../enum/actions';
import { UpdateAccessToProjectDto } from './dto/updateAccessToProjectDto';
import { UserGroup } from '../../BaseEntities/user-group/entities/user-group.entity';

jest.mock('node:fs/promises', () => ({
  mkdir: jest.fn(),
  writeFile: jest.fn(),
  rm: jest.fn(),
}));
import * as fsPromises from 'node:fs/promises';

describe('LinkGroupProjectService', () => {
  let service: LinkGroupProjectService;
  let repo: jest.Mocked<Repository<LinkGroupProject>>;
  let projectService: jest.Mocked<ProjectService>;
  let groupService: jest.Mocked<UserGroupService>;
  let linkUserGroupService: jest.Mocked<LinkUserGroupService>;

  let snapshotService: jest.Mocked<SnapshotService>;
  let annotationPageService: jest.Mocked<AnnotationPageService>;
  let metadataService: jest.Mocked<MetadataService>;

  beforeEach(async () => {
    const repoMock: Partial<jest.Mocked<Repository<LinkGroupProject>>> = {
      find: jest.fn(),
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };

    const projectServiceMock: Partial<jest.Mocked<ProjectService>> = {
      findOne: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      remove: jest.fn(),
      lockProject: jest.fn(),
      findProjectsByPartialNameAndUserGroup: jest.fn(),
    };

    const groupServiceMock: Partial<jest.Mocked<UserGroupService>> = {
      findOne: jest.fn(),
      findUserPersonalGroup: jest.fn(),
    };

    const linkUserGroupServiceMock: Partial<jest.Mocked<LinkUserGroupService>> =
      {
        findUserPersonalGroup: jest.fn(),
        findALlGroupsForUser: jest.fn(),
      };

    const snapshotServiceMock: Partial<jest.Mocked<SnapshotService>> = {
      createSnapshot: jest.fn(),
      findOne: jest.fn(),
      findOneInProject: jest.fn(),
      updateSnapshot: jest.fn(),
      deleteSnapshot: jest.fn(),
      createSnapshotWithContent: jest.fn(),
      replaceContent: jest.fn(),
    };

    const annotationPageServiceMock: Partial<
      jest.Mocked<AnnotationPageService>
    > = {
      findAllProjectAnnotation: jest.fn(),
      copyProjectAnnotations: jest.fn(),
    };

    const metadataServiceMock: Partial<jest.Mocked<MetadataService>> = {
      duplicateMetadata: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LinkGroupProjectService,
        {
          provide: getRepositoryToken(LinkGroupProject),
          useValue: repoMock,
        },
        { provide: ProjectService, useValue: projectServiceMock },
        { provide: UserGroupService, useValue: groupServiceMock },
        { provide: LinkUserGroupService, useValue: linkUserGroupServiceMock },
        { provide: SnapshotService, useValue: snapshotServiceMock },
        { provide: AnnotationPageService, useValue: annotationPageServiceMock },
        { provide: MetadataService, useValue: metadataServiceMock },
      ],
    }).compile();

    service = module.get(LinkGroupProjectService);
    repo = module.get(getRepositoryToken(LinkGroupProject)) as jest.Mocked<
      Repository<LinkGroupProject>
    >;
    projectService = module.get(ProjectService) as jest.Mocked<ProjectService>;
    groupService = module.get(
      UserGroupService,
    ) as jest.Mocked<UserGroupService>;
    linkUserGroupService = module.get(
      LinkUserGroupService,
    ) as jest.Mocked<LinkUserGroupService>;
    snapshotService = module.get(
      SnapshotService,
    ) as jest.Mocked<SnapshotService>;
    annotationPageService = module.get(
      AnnotationPageService,
    ) as jest.Mocked<AnnotationPageService>;
    metadataService = module.get(
      MetadataService,
    ) as jest.Mocked<MetadataService>;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('checkPolicies', () => {
    it('throws ForbiddenException when user has no linkEntity', async () => {
      jest.spyOn(service, 'getHighestRightForProject').mockResolvedValue(null);

      const callback = jest.fn();

      await expect(
        service.checkPolicies(ActionType.READ, 1, 1, callback),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(callback).not.toHaveBeenCalled();
    });

    const { READER, EDITOR, ADMIN } = GroupProjectRights;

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
      '%s with project rights %s: allowed=%s',
      async (action, rights, allowed) => {
        const linkEntity = { rights } as LinkGroupProject;
        const highest = jest
          .spyOn(service, 'getHighestRightForProject')
          .mockResolvedValue(linkEntity);
        const callback = jest.fn().mockResolvedValue('ok');

        const result = service.checkPolicies(action, 1, 2, callback);

        if (allowed) {
          await expect(result).resolves.toBe('ok');
          expect(callback).toHaveBeenCalledWith(linkEntity);
        } else {
          await expect(result).rejects.toBeInstanceOf(ForbiddenException);
          expect(callback).not.toHaveBeenCalled();
        }
        expect(highest).toHaveBeenCalledWith(1, 2);
      },
    );

    it('never runs the callback for an action it does not know', async () => {
      jest
        .spyOn(service, 'getHighestRightForProject')
        .mockResolvedValue({ rights: ADMIN } as LinkGroupProject);
      const callback = jest.fn();
      await expect(
        service.checkPolicies(ActionType.ADMIN, 1, 2, callback),
      ).rejects.toThrow();
      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe('updateAccessToProject', () => {
    const dto = (rights: GroupProjectRights): UpdateAccessToProjectDto =>
      ({ projectId: 1, groupId: 2, rights }) as any;
    const callerHas = (rights: GroupProjectRights) =>
      jest
        .spyOn(service, 'getHighestRightForProject')
        .mockResolvedValue({ rights } as any);

    it('throws ForbiddenException when trying to give higher rights than current user', async () => {
      callerHas(GroupProjectRights.EDITOR);
      repo.findOne.mockResolvedValue({
        id: 5,
        rights: GroupProjectRights.READER,
      } as any);

      await expect(
        service.updateAccessToProject(dto(GroupProjectRights.ADMIN), 10),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when an editor downgrades an admin', async () => {
      callerHas(GroupProjectRights.EDITOR);
      repo.findOne.mockResolvedValue({
        id: 5,
        rights: GroupProjectRights.ADMIN,
      } as any);

      await expect(
        service.updateAccessToProject(dto(GroupProjectRights.READER), 10),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the group has no access yet', async () => {
      callerHas(GroupProjectRights.ADMIN);
      repo.findOne.mockResolvedValue(null);

      await expect(
        service.updateAccessToProject(dto(GroupProjectRights.READER), 10),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('updates linkGroupProject when allowed', async () => {
      callerHas(GroupProjectRights.ADMIN);
      repo.findOne.mockResolvedValue({
        id: 5,
        rights: GroupProjectRights.ADMIN,
      } as any);
      const updateResult = { affected: 1 };
      repo.update.mockResolvedValue(updateResult as any);

      const result = await service.updateAccessToProject(
        dto(GroupProjectRights.READER),
        10,
      );

      expect(repo.findOne).toHaveBeenCalledWith({
        where: { project: { id: 1 }, user_group: { id: 2 } },
      });
      expect(repo.update).toHaveBeenCalledWith(5, {
        rights: GroupProjectRights.READER,
      });
      expect(result).toBe(updateResult);
    });
  });

  describe('getHighestRightForProject', () => {
    it('returns null when no links found', async () => {
      const userPersonalGroup = { id: 1 } as UserGroup;
      groupService.findUserPersonalGroup.mockResolvedValue(userPersonalGroup);
      linkUserGroupService.findALlGroupsForUser.mockResolvedValue([] as any);

      repo.find.mockResolvedValue([] as any);

      const result = await service.getHighestRightForProject(10, 123);

      expect(result).toBeNull();
    });

    it('returns link with highest rights among all groups', async () => {
      const userPersonalGroup = { id: 1 } as UserGroup;
      groupService.findUserPersonalGroup.mockResolvedValue(userPersonalGroup);
      linkUserGroupService.findALlGroupsForUser.mockResolvedValue([
        { id: 2 } as UserGroup,
        { id: 3 } as UserGroup,
      ] as any);

      // order: group 2, group 3, personal group 1
      repo.find
        .mockResolvedValueOnce([{ rights: GroupProjectRights.READER } as any]) // group 2
        .mockResolvedValueOnce([{ rights: GroupProjectRights.EDITOR } as any]) // group 3
        .mockResolvedValueOnce([{ rights: GroupProjectRights.ADMIN } as any]); // personal group

      const result = await service.getHighestRightForProject(10, 123);

      expect(repo.find).toHaveBeenCalledTimes(3);
      expect(result.rights).toBe(GroupProjectRights.ADMIN);
    });
  });

  describe('isProjectLocked', () => {
    it('returns false when project has no lock', async () => {
      projectService.findOne.mockResolvedValue({
        id: 1,
        lockedByUserId: null,
        lockedAt: null,
      } as any);

      const result = await service.isProjectLocked(1, 10);

      expect(projectService.findOne).toHaveBeenCalledWith(1);
      expect(result).toBe(false);
    });

    it('returns -1 when user is the one who locked the project', async () => {
      projectService.findOne.mockResolvedValue({
        id: 1,
        lockedByUserId: 10,
        lockedAt: new Date().toISOString(),
      } as any);

      const result = await service.isProjectLocked(1, 10);

      expect(result).toBe(-1);
    });

    it('returns lockedByUserId when lock is still relevant and from another user', async () => {
      projectService.findOne.mockResolvedValue({
        id: 1,
        lockedByUserId: 20,
        lockedAt: new Date(Date.now() - 60 * 1000).toISOString(),
      } as any);

      const result = await service.isProjectLocked(1, 10);

      expect(result).toBe(20);
    });

    it('returns false when lock is stale (older than 2 minutes)', async () => {
      projectService.findOne.mockResolvedValue({
        id: 1,
        lockedByUserId: 20,
        lockedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      } as any);

      const result = await service.isProjectLocked(1, 10);

      expect(result).toBe(false);
    });

    it('wraps errors in InternalServerErrorException', async () => {
      projectService.findOne.mockImplementation(() => {
        throw new Error('DB error');
      });

      await expect(service.isProjectLocked(1, 10)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });
  });

  describe('snapshots', () => {
    const snapshot = {
      id: 5,
      title: 'Before',
      hash: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3',
    } as any;

    beforeEach(() => jest.clearAllMocks());

    it('renames without touching the frozen workspace.json', async () => {
      snapshotService.findOneInProject.mockResolvedValue(snapshot);
      snapshotService.updateSnapshot.mockResolvedValue({
        ...snapshot,
        title: 'After',
      });
      await service.updateSnapshot('After', 5, 7);
      expect(snapshotService.findOneInProject).toHaveBeenCalledWith(5, 7);
      expect(snapshotService.updateSnapshot).toHaveBeenCalledWith(5, {
        ...snapshot,
        title: 'After',
      });
      expect(fsPromises.writeFile).not.toHaveBeenCalled();
    });

    it("refuses to rename or delete another project's snapshot", async () => {
      snapshotService.findOneInProject.mockResolvedValue(null);
      await expect(service.updateSnapshot('x', 5, 99)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.deleteSnapshot(5, 99)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(snapshotService.updateSnapshot).not.toHaveBeenCalled();
      expect(snapshotService.deleteSnapshot).not.toHaveBeenCalled();
      expect(fsPromises.rm).not.toHaveBeenCalled();
    });

    it("deletes the snapshot's folder and row, even if the folder cannot be removed", async () => {
      snapshotService.findOneInProject.mockResolvedValue(snapshot);
      (fsPromises.rm as jest.Mock).mockRejectedValueOnce(new Error('EACCES'));
      await service.deleteSnapshot(5, 7);
      expect(fsPromises.rm).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp(`/${snapshot.hash}$`)),
        { recursive: true, force: true },
      );
      expect(snapshotService.deleteSnapshot).toHaveBeenCalledWith(5);
    });

    it.each(['', '..', 'a/b', undefined])(
      'never removes a folder for a snapshot hash like %p',
      async (hash) => {
        snapshotService.findOneInProject.mockResolvedValue({
          ...snapshot,
          hash,
        });
        await service.deleteSnapshot(5, 7);
        expect(fsPromises.rm).not.toHaveBeenCalled();
        expect(snapshotService.deleteSnapshot).toHaveBeenCalledWith(5);
      },
    );
  });

  describe('republishSnapshot', () => {
    const snapshot = {
      id: 5,
      title: 'Kept',
      hash: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3',
      moderation: SnapshotModeration.OK,
    } as any;
    const project = {
      id: 7,
      userWorkspace: { windows: {}, catalog: [{ manifestId: 'https://x/m' }] },
    } as any;

    beforeEach(() => {
      jest.clearAllMocks();
      delete process.env.SNAPSHOT_MAX_SIZE_MB;
      snapshotService.findOneInProject.mockResolvedValue(snapshot);
      projectService.findOne.mockResolvedValue(project);
      annotationPageService.findAllProjectAnnotation.mockResolvedValue([]);
      snapshotService.replaceContent.mockResolvedValue(snapshot);
    });
    afterAll(() => delete process.env.SNAPSHOT_MAX_SIZE_MB);

    it('replaces the content with the project as it is now', async () => {
      await expect(service.republishSnapshot(5, 7)).resolves.toBe(snapshot);
      expect(snapshotService.findOneInProject).toHaveBeenCalledWith(5, 7);
      expect(projectService.findOne).toHaveBeenCalledWith(7);
      const [id, text] = snapshotService.replaceContent.mock.calls[0];
      expect(id).toBe(5);
      const parsed = JSON.parse(text);
      expect(typeof parsed.generated_at).toBe('number');
      expect(parsed.workspace.catalog).toEqual([{ manifestId: 'https://x/m' }]);
      expect(snapshotService.createSnapshotWithContent).not.toHaveBeenCalled();
      expect(snapshotService.updateSnapshot).not.toHaveBeenCalled();
    });

    it('removes the old snapshot folder after the content is stored', async () => {
      await service.republishSnapshot(5, 7);
      expect(fsPromises.rm).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp(`/${snapshot.hash}$`)),
        { recursive: true, force: true },
      );
      expect(
        snapshotService.replaceContent.mock.invocationCallOrder[0],
      ).toBeLessThan((fsPromises.rm as jest.Mock).mock.invocationCallOrder[0]);
    });

    it('only warns when the old folder cannot be removed', async () => {
      (fsPromises.rm as jest.Mock).mockRejectedValueOnce(new Error('EACCES'));
      const warn = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      try {
        await expect(service.republishSnapshot(5, 7)).resolves.toBe(snapshot);
        expect(warn).toHaveBeenCalledWith(
          'Snapshot 5 updated, but its old folder could not be removed: EACCES',
        );
      } finally {
        warn.mockRestore();
      }
    });

    it.each(['', '..', 'a/b', undefined])(
      'never removes a folder for a snapshot hash like %p',
      async (hash) => {
        snapshotService.findOneInProject.mockResolvedValue({
          ...snapshot,
          hash,
        });
        await service.republishSnapshot(5, 7);
        expect(snapshotService.replaceContent).toHaveBeenCalled();
        expect(fsPromises.rm).not.toHaveBeenCalled();
      },
    );

    it('keeps the old folder when the content could not be stored', async () => {
      snapshotService.replaceContent.mockRejectedValue(new Error('db down'));
      await expect(service.republishSnapshot(5, 7)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
      expect(fsPromises.rm).not.toHaveBeenCalled();
    });

    it("answers 404 for another project's snapshot", async () => {
      snapshotService.findOneInProject.mockResolvedValue(null);
      await expect(service.republishSnapshot(5, 99)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(snapshotService.replaceContent).not.toHaveBeenCalled();
    });

    it('answers 409 for a taken-down snapshot', async () => {
      snapshotService.findOneInProject.mockResolvedValue({
        ...snapshot,
        moderation: SnapshotModeration.TAKEN_DOWN,
      });
      await expect(service.republishSnapshot(5, 7)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(snapshotService.replaceContent).not.toHaveBeenCalled();
    });

    it('updates an unlisted snapshot', async () => {
      snapshotService.findOneInProject.mockResolvedValue({
        ...snapshot,
        moderation: SnapshotModeration.UNLISTED,
      });
      await service.republishSnapshot(5, 7);
      expect(snapshotService.replaceContent).toHaveBeenCalled();
    });

    it('answers 400 when the project has no workspace', async () => {
      projectService.findOne.mockResolvedValue({
        id: 7,
        userWorkspace: null,
      } as any);
      await expect(service.republishSnapshot(5, 7)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(snapshotService.replaceContent).not.toHaveBeenCalled();
    });

    it('answers 413 over the size limit', async () => {
      process.env.SNAPSHOT_MAX_SIZE_MB = '0.00001';
      await expect(service.republishSnapshot(5, 7)).rejects.toBeInstanceOf(
        PayloadTooLargeException,
      );
      expect(snapshotService.replaceContent).not.toHaveBeenCalled();
    });

    it('hides unexpected errors behind a 500', async () => {
      snapshotService.replaceContent.mockRejectedValue(new Error('db down'));
      await expect(service.republishSnapshot(5, 7)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });
  });

  describe('duplicateProject', () => {
    const original = {
      id: 1,
      rights: GroupProjectRights.ADMIN,
      project: {
        id: 7,
        title: 'Original',
        ownerId: 3,
        userWorkspace: { windows: {} },
        created_at: new Date(),
        updated_at: new Date(),
      },
      user_group: { id: 2 },
    } as unknown as LinkGroupProject;
    const duplicated = {
      id: 9,
      project: { id: 8 },
    } as unknown as LinkGroupProject;

    beforeEach(() => {
      repo.findOne.mockResolvedValue(original);
      jest.spyOn(service, 'createProject').mockResolvedValue(duplicated);
      jest.spyOn(service, 'deleteProject').mockResolvedValue(undefined as any);
    });

    it('copies the project, its metadata and its annotations', async () => {
      const result = await service.duplicateProject(7, 4);

      expect(result).toBe(duplicated);
      expect(service.createProject).toHaveBeenCalledWith(
        expect.objectContaining({
          ownerId: 4,
          title: 'Original',
          userWorkspace: { windows: {} },
        }),
      );
      expect(metadataService.duplicateMetadata).toHaveBeenCalledWith(
        expect.anything(),
        7,
        8,
      );
      expect(annotationPageService.copyProjectAnnotations).toHaveBeenCalledWith(
        7,
        8,
      );
      expect(service.deleteProject).not.toHaveBeenCalled();
    });

    it('leaves the annotations out when asked to', async () => {
      const result = await service.duplicateProject(7, 4, {
        copyAnnotations: false,
      });

      expect(result).toBe(duplicated);
      expect(metadataService.duplicateMetadata).toHaveBeenCalledWith(
        expect.anything(),
        7,
        8,
      );
      expect(
        annotationPageService.copyProjectAnnotations,
      ).not.toHaveBeenCalled();
      expect(service.deleteProject).not.toHaveBeenCalled();
    });

    it('removes the new project when the annotations cannot be copied', async () => {
      annotationPageService.copyProjectAnnotations.mockRejectedValue(
        new Error('db down'),
      );

      await expect(service.duplicateProject(7, 4)).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(service.deleteProject).toHaveBeenCalledWith(8);
    });

    it('removes the new project when the metadata cannot be copied', async () => {
      metadataService.duplicateMetadata.mockRejectedValue(new Error('nope'));

      await expect(service.duplicateProject(7, 4)).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(service.deleteProject).toHaveBeenCalledWith(8);
      expect(
        annotationPageService.copyProjectAnnotations,
      ).not.toHaveBeenCalled();
    });

    it('creates nothing when the project does not exist', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(service.duplicateProject(7, 4)).rejects.toThrow(
        NotFoundException,
      );
      expect(service.createProject).not.toHaveBeenCalled();
    });
  });
});
