import { noPlansModule } from '../../plans/no-plans.testing';
import { Test, TestingModule } from '@nestjs/testing';
import { LinkGroupProjectController } from './link-group-project.controller';
import { LinkGroupProjectService } from './link-group-project.service';
import { ForbiddenException } from '@nestjs/common';
import { GroupProjectRights } from '../../enum/rights';
import { ActionType } from '../../enum/actions';
import { AuthGuard } from '../../auth/auth.guard';
import { LinkUserGroupService } from '../link-user-group/link-user-group.service';
import { PublishPolicyService } from '../../publish-policy/publish-policy.service';

const mockLinkGroupProjectService = {
  findAllGroupProjectByUserGroupId: jest.fn(),
  getProjectRelations: jest.fn(),
  checkPolicies: jest.fn(),
  lockProject: jest.fn(),
  updateProject: jest.fn(),
  addProjectToGroup: jest.fn(),
  getHighestRightForProject: jest.fn(),
  updateAccessToProject: jest.fn(),
  deleteProject: jest.fn(),
  RemoveProjectToGroup: jest.fn(),
  removeAccessAs: jest.fn(),
  removeProjectFromUser: jest.fn(),
  searchForUserGroupProjectWithPartialProjectName: jest.fn(),
  createProject: jest.fn(),
  findAllUserProjects: jest.fn(),
  duplicateProject: jest.fn(),
  generateProjectSnapshot: jest.fn(),
  updateSnapshot: jest.fn(),
  deleteSnapshot: jest.fn(),
  republishSnapshot: jest.fn(),
  isProjectLocked: jest.fn(),
} as any;

const mockLinkUserGroupService = {
  getHighestRightForGroup: jest.fn(),
} as any;

const mockPublishPolicy = {
  assertCanPublish: jest.fn(),
};

const mockAuthGuard = {
  canActivate: jest.fn(() => true),
};

describe('LinkGroupProjectController', () => {
  let controller: LinkGroupProjectController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [noPlansModule],
      controllers: [LinkGroupProjectController],
      providers: [
        {
          provide: LinkGroupProjectService,
          useValue: mockLinkGroupProjectService,
        },
        {
          provide: LinkUserGroupService,
          useValue: mockLinkUserGroupService,
        },
        { provide: PublishPolicyService, useValue: mockPublishPolicy },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue(mockAuthGuard)
      .compile();

    controller = module.get<LinkGroupProjectController>(
      LinkGroupProjectController,
    );

    jest.clearAllMocks();
    mockLinkUserGroupService.getHighestRightForGroup.mockResolvedValue({
      rights: 'reader',
    });
    mockLinkGroupProjectService.getHighestRightForProject.mockResolvedValue({
      rights: GroupProjectRights.READER,
    });

    mockLinkGroupProjectService.checkPolicies.mockImplementation(
      async (_action, _userSub, _projectId, cb: any) =>
        cb({ project: { id: _projectId } }),
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getAllGroupProjects should call service with groupId', async () => {
    const result = [{ id: 1 }] as any;
    mockLinkGroupProjectService.findAllGroupProjectByUserGroupId.mockResolvedValue(
      result,
    );

    await expect(
      controller.getAllGroupProjects(1, { user: { sub: 42 } }),
    ).resolves.toBe(result);
    expect(
      mockLinkUserGroupService.getHighestRightForGroup,
    ).toHaveBeenCalledWith(1, 42);
    expect(
      mockLinkGroupProjectService.findAllGroupProjectByUserGroupId,
    ).toHaveBeenCalledWith(1);
  });

  it('getAllGroupProjects refuses a group the caller is not in', async () => {
    mockLinkUserGroupService.getHighestRightForGroup.mockResolvedValue(
      undefined,
    );
    await expect(
      controller.getAllGroupProjects(1, { user: { sub: 42 } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      mockLinkGroupProjectService.findAllGroupProjectByUserGroupId,
    ).not.toHaveBeenCalled();
  });

  it('getProjectRelation should call service with projectId', async () => {
    const result = { projectId: 1 } as any;
    mockLinkGroupProjectService.getProjectRelations.mockResolvedValue(result);

    await expect(
      controller.getProjectRelation(1, { user: { sub: 42 } }),
    ).resolves.toBe(result);
    expect(
      mockLinkGroupProjectService.getProjectRelations,
    ).toHaveBeenCalledWith(1);
  });

  it('getProjectRelation refuses a user with no rights on the project', async () => {
    mockLinkGroupProjectService.getHighestRightForProject.mockResolvedValue(
      null,
    );
    await expect(
      controller.getProjectRelation(1, { user: { sub: 42 } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      mockLinkGroupProjectService.getProjectRelations,
    ).not.toHaveBeenCalled();
  });

  it('handleLockProject should call checkPolicies then lockProject', async () => {
    const dto = { projectId: 123, lock: true } as any;
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    mockLinkGroupProjectService.lockProject.mockResolvedValue('locked');

    const resp = await controller.handleLockProject(dto, request);

    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      42,
      123,
      expect.any(Function),
    );
    expect(mockLinkGroupProjectService.lockProject).toHaveBeenCalledWith(
      123,
      true,
      42,
    );
    expect(resp).toBe('locked');
  });

  it('update should call updateProject inside checkPolicies', async () => {
    const dto = { project: { id: 5 }, foo: 'bar' } as any;
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    const result = { linkId: 99 } as any;
    mockLinkGroupProjectService.updateProject.mockResolvedValue(result);

    const resp = await controller.update(dto, request);

    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      42,
      5,
      expect.any(Function),
    );
    expect(mockLinkGroupProjectService.updateProject).toHaveBeenCalledWith(
      dto,
      42,
    );
    expect(resp).toBe(result);
  });

  it('addProjectToGroup checks the caller right then calls the service', async () => {
    const dto = { projectId: 7, groupId: 3 } as any;
    const request = { user: { sub: 42 } };
    const result = [{ id: 1 }] as any;
    mockLinkGroupProjectService.getHighestRightForProject.mockResolvedValue({
      rights: GroupProjectRights.ADMIN,
    });
    mockLinkGroupProjectService.addProjectToGroup.mockResolvedValue(result);

    const resp = await controller.addProjectToGroup(dto, request);

    expect(
      mockLinkGroupProjectService.getHighestRightForProject,
    ).toHaveBeenCalledWith(42, 7);
    expect(mockLinkGroupProjectService.addProjectToGroup).toHaveBeenCalledWith({
      ...dto,
      rights: GroupProjectRights.READER,
    });
    expect(resp).toBe(result);
  });

  it('addProjectToGroup refuses a reader', async () => {
    mockLinkGroupProjectService.getHighestRightForProject.mockResolvedValue({
      rights: GroupProjectRights.READER,
    });

    await expect(
      controller.addProjectToGroup({ projectId: 7, groupId: 3 } as any, {
        user: { sub: 42 },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('updateAccessToProject checks write rights then calls the service', async () => {
    const dto = { projectId: 8, rights: 'reader', groupId: 3 } as any;
    const request = { user: { sub: 42 } };
    mockLinkGroupProjectService.getHighestRightForProject.mockResolvedValue({
      rights: GroupProjectRights.EDITOR,
    });
    mockLinkGroupProjectService.updateAccessToProject.mockResolvedValue(
      undefined,
    );

    const resp = await controller.updateAccessToProject(dto, request);

    expect(
      mockLinkGroupProjectService.updateAccessToProject,
    ).toHaveBeenCalledWith(dto, 42);
    expect(resp).toBeUndefined();
  });

  it('updateAccessToProject refuses a reader', async () => {
    const dto = { projectId: 8, rights: 'reader', groupId: 3 } as any;
    await expect(
      controller.updateAccessToProject(dto, { user: { sub: 42 } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      mockLinkGroupProjectService.updateAccessToProject,
    ).not.toHaveBeenCalled();
  });

  it('deleteProject should call deleteProject via checkPolicies with linkEntity', async () => {
    const projectId = 10;
    const request = {
      metadata: { action: ActionType.DELETE },
      user: { sub: 42 },
    };

    mockLinkGroupProjectService.checkPolicies.mockImplementationOnce(
      async (_action, _userSub, _projectId, cb: any) =>
        cb({ project: { id: projectId } }),
    );
    mockLinkGroupProjectService.deleteProject.mockResolvedValue('deleted');

    const resp = await controller.deleteProject(projectId, request);

    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.DELETE,
      42,
      projectId,
      expect.any(Function),
    );
    expect(mockLinkGroupProjectService.deleteProject).toHaveBeenCalledWith(
      projectId,
    );
    expect(resp).toBe('deleted');
  });

  it('deleteGroupProjectLink removes the link on behalf of the caller', async () => {
    const projectId = 11;
    const groupId = 2;
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    mockLinkGroupProjectService.removeAccessAs.mockResolvedValue('removed');

    const resp = await controller.deleteGroupProjectLink(
      projectId,
      groupId,
      request,
    );

    expect(mockLinkGroupProjectService.removeAccessAs).toHaveBeenCalledWith(
      projectId,
      groupId,
      42,
    );
    expect(resp).toBe('removed');
  });

  it('removeProjectFromUser should call service with projectId and user.sub', async () => {
    const projectId = 12;
    const request = { user: { sub: 42 } };
    mockLinkGroupProjectService.removeProjectFromUser.mockResolvedValue('ok');

    const resp = await controller.removeProjectFromUser(projectId, request);

    expect(
      mockLinkGroupProjectService.removeProjectFromUser,
    ).toHaveBeenCalledWith(projectId, 42);
    expect(resp).toBe('ok');
  });

  it('lookingForProject should call searchForUserGroupProjectWithPartialProjectName', async () => {
    const result = [{ id: 1 }] as any;
    mockLinkGroupProjectService.searchForUserGroupProjectWithPartialProjectName.mockReturnValue(
      result,
    );

    const resp = await controller.lookingForProject('proj', 10, {
      user: { sub: 42 },
    });

    expect(resp).toBe(result);
    expect(
      mockLinkGroupProjectService.searchForUserGroupProjectWithPartialProjectName,
    ).toHaveBeenCalledWith('proj', 10);
  });

  it('createProject owns the project to the caller, not to the body', async () => {
    const dto = { id: 99, title: 'p1', ownerId: 7, metadata: {} } as any;
    const result = { id: 1 } as any;
    mockLinkGroupProjectService.createProject.mockReturnValue(result);

    const resp = await controller.createProject(dto, { user: { sub: 42 } });

    expect(resp).toBe(result);
    const sent = mockLinkGroupProjectService.createProject.mock.calls[0][0];
    expect(sent).toMatchObject({ title: 'p1', ownerId: 42, metadata: {} });
    expect(sent.id).toBeUndefined();
  });

  it('getAllUsersProjects should return projects when userId matches token sub', async () => {
    const userId = 42;
    const request = { user: { sub: 42 } };
    const result = [{ id: 1 }] as any;
    mockLinkGroupProjectService.findAllUserProjects.mockResolvedValue(result);

    const resp = await controller.getAllUsersProjects(userId, request);

    expect(
      mockLinkGroupProjectService.findAllUserProjects,
    ).toHaveBeenCalledWith(userId);
    expect(resp).toBe(result);
  });

  it('getAllUsersProjects should throw 403 when userId differs from token sub', async () => {
    const userId = 1;
    const request = { user: { sub: 42 } };

    await expect(
      controller.getAllUsersProjects(userId, request),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      mockLinkGroupProjectService.findAllUserProjects,
    ).not.toHaveBeenCalled();
  });

  it('duplicateProject should call service via checkPolicies', async () => {
    const projectId = 13;
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    const result = { id: 99 } as any;
    mockLinkGroupProjectService.duplicateProject.mockResolvedValue(result);

    const resp = await controller.duplicateProject(
      projectId,
      undefined,
      request,
    );

    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      42,
      projectId,
      expect.any(Function),
    );
    expect(mockLinkGroupProjectService.duplicateProject).toHaveBeenCalledWith(
      projectId,
      42,
      { copyAnnotations: true },
    );
    expect(resp).toBe(result);
  });

  it.each([
    ['false', false],
    ['FALSE', false],
    ['true', true],
    ['', true],
    [['false', 'false'], true],
  ])(
    'duplicateProject reads copyAnnotations=%p as %p',
    async (param, expected) => {
      const request = {
        metadata: { action: ActionType.UPDATE },
        user: { sub: 42 },
      };
      mockLinkGroupProjectService.duplicateProject.mockResolvedValue({});

      await controller.duplicateProject(13, param, request);

      expect(
        mockLinkGroupProjectService.duplicateProject,
      ).toHaveBeenLastCalledWith(13, 42, { copyAnnotations: expected });
    },
  );

  it('generateSnapshot should set creatorId and call service via checkPolicies', async () => {
    const dto: any = { projectId: 14 };
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    const result = { snapshotId: 1 } as any;
    mockLinkGroupProjectService.generateProjectSnapshot.mockResolvedValue(
      result,
    );

    const resp = await controller.generateSnapshot(dto, request);

    expect(dto.creatorId).toBe(42);
    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      42,
      14,
      expect.any(Function),
    );
    expect(
      mockLinkGroupProjectService.generateProjectSnapshot,
    ).toHaveBeenCalledWith(dto, 42);
    expect(resp).toBe(result);
  });

  it('updateSnapshot should call service via checkPolicies', async () => {
    const dto: any = {
      title: 'new',
      snapshotId: 5,
      projectId: 15,
    };
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    const result = 'updated';
    mockLinkGroupProjectService.updateSnapshot.mockResolvedValue(result);

    const resp = await controller.updateSnapshot(dto, request);

    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      42,
      15,
      expect.any(Function),
    );
    expect(mockLinkGroupProjectService.updateSnapshot).toHaveBeenCalledWith(
      'new',
      5,
      15,
    );
    expect(resp).toBe(result);
  });

  it('republishSnapshot checks rights, then publishing, then calls the service', async () => {
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    const result = { id: 5 } as any;
    mockLinkGroupProjectService.republishSnapshot.mockResolvedValue(result);

    const resp = await controller.republishSnapshot(
      { snapshotId: 5, projectId: 17 },
      request,
    );

    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      42,
      17,
      expect.any(Function),
    );
    expect(mockPublishPolicy.assertCanPublish).toHaveBeenCalledWith(42, 17);
    expect(mockLinkGroupProjectService.republishSnapshot).toHaveBeenCalledWith(
      5,
      17,
    );
    expect(resp).toBe(result);
  });

  it('republishSnapshot stops when publishing is off', async () => {
    mockPublishPolicy.assertCanPublish.mockRejectedValueOnce(new Error('off'));
    await expect(
      controller.republishSnapshot(
        { snapshotId: 5, projectId: 17 },
        { metadata: { action: ActionType.UPDATE }, user: { sub: 42 } },
      ),
    ).rejects.toThrow('off');
    expect(
      mockLinkGroupProjectService.republishSnapshot,
    ).not.toHaveBeenCalled();
  });

  it('deleteSnapshot should call service via checkPolicies', async () => {
    const snapshotId = 5;
    const projectId = 16;
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    const result = 'deleted';
    mockLinkGroupProjectService.deleteSnapshot.mockResolvedValue(result);

    const resp = await controller.deleteSnapshot(
      snapshotId,
      projectId,
      request,
    );

    expect(mockLinkGroupProjectService.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      42,
      projectId,
      expect.any(Function),
    );
    expect(mockLinkGroupProjectService.deleteSnapshot).toHaveBeenCalledWith(
      snapshotId,
      projectId,
    );
    expect(resp).toBe(result);
  });

  describe('when publishing is refused', async () => {
    const request = {
      metadata: { action: ActionType.UPDATE },
      user: { sub: 42 },
    };
    beforeEach(() => {
      mockPublishPolicy.assertCanPublish.mockRejectedValue(
        new ForbiddenException('Publishing is disabled on this instance'),
      );
    });

    it('generateSnapshot answers 403 and creates nothing', async () => {
      await expect(
        controller.generateSnapshot({ projectId: 14 } as any, request),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockPublishPolicy.assertCanPublish).toHaveBeenCalledWith(42, 14);
      expect(
        mockLinkGroupProjectService.generateProjectSnapshot,
      ).not.toHaveBeenCalled();
    });

    it('updateSnapshot answers 403 and changes nothing', async () => {
      await expect(
        controller.updateSnapshot(
          { title: 'x', snapshotId: 5, projectId: 15 },
          request,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockPublishPolicy.assertCanPublish).toHaveBeenCalledWith(42, 15);
      expect(mockLinkGroupProjectService.updateSnapshot).not.toHaveBeenCalled();
    });

    it('deleteSnapshot still works', async () => {
      mockLinkGroupProjectService.deleteSnapshot.mockResolvedValue('deleted');
      await expect(controller.deleteSnapshot(5, 16, request)).resolves.toBe(
        'deleted',
      );
      expect(mockPublishPolicy.assertCanPublish).not.toHaveBeenCalled();
    });
  });

  it('isLocked should call service with projectId and user.sub', async () => {
    const projectId = 17;
    const request = { user: { sub: 42 } };
    const result = { locked: true };
    mockLinkGroupProjectService.isProjectLocked.mockResolvedValue(result);

    const resp = await controller.isLocked(projectId, request);

    expect(mockLinkGroupProjectService.isProjectLocked).toHaveBeenCalledWith(
      projectId,
      42,
    );
    expect(resp).toBe(result);
  });
});
