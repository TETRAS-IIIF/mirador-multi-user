// jsdom (HTML uploads) is ESM-only under jest: not needed here.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: (content: string) => content,
  addIDToHtmlElementWithText: (content: string) => content,
  addScriptTagInHtmlDocument: (content: string) => content,
}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import {
  CallHandler,
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as fs from 'fs';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { AuthGuard } from '../src/auth/auth.guard';
import { LinkGroupProjectController } from '../src/LinkModules/link-group-project/link-group-project.controller';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { LinkGroupProjectService } from '../src/LinkModules/link-group-project/link-group-project.service';
import { LinkUserGroupController } from '../src/LinkModules/link-user-group/link-user-group.controller';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkManifestGroupController } from '../src/LinkModules/link-manifest-group/link-manifest-group.controller';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkMediaGroupController } from '../src/LinkModules/link-media-group/link-media-group.controller';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { LinkMetadataFormatGroupController } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.controller';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { SettingsController } from '../src/BaseEntities/setting/setting.controller';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { AnnotationPageController } from '../src/BaseEntities/annotation-page/annotation-page.controller';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { MetadataController } from '../src/BaseEntities/metadata/metadata.controller';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { MetadataAccessService } from '../src/BaseEntities/metadata/metadata-access.service';
import { UsersController } from '../src/BaseEntities/users/users.controller';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { MediaInterceptor } from '../src/utils/Custom_pipes/manifest-creation.pipe';
import { MediaLinkInterceptor } from '../src/utils/Custom_pipes/media-link.pipe';
import { GroupProjectRights } from '../src/enum/rights';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { UPLOAD_FOLDER } from '../src/utils/constants';

// UPLOAD_FOLDER is absolute, fixed when the module loads: point it at a
// temporary folder before the app is built (the test works in its parent).
jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-uploads-'));
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: path.join(dir, 'upload'),
  };
});

/**
 * The global ValidationPipe (whitelist) against the real controllers and
 * DTOs, with the payloads the frontend sends (copied from
 * frontend/src/features/** /api). Services are mocked: each test checks what
 * reached the service: every field the route needs is kept, extra fields
 * are dropped. No database needed.
 */
describe('global validation whitelist (e2e)', () => {
  const USER = 7;
  let app: INestApplication;
  let cwd: string;
  let tmp: string;

  const passThroughPolicies = jest.fn(
    async (_action, _user, id, callback: (link: any) => Promise<unknown>) =>
      callback({ project: { id }, rights: GroupProjectRights.ADMIN }),
  );
  const projects = {
    checkPolicies: passThroughPolicies,
    createProject: jest.fn(async () => ({})),
    updateProject: jest.fn(async () => ({})),
    addProjectToGroup: jest.fn(async () => ({})),
    updateAccessToProject: jest.fn(async () => ({})),
    lockProject: jest.fn(async () => ({})),
    generateProjectSnapshot: jest.fn(async () => ({})),
    getHighestRightForProject: jest.fn(async () => ({
      rights: GroupProjectRights.ADMIN,
    })),
  };
  const groups = {
    checkPolicies: passThroughPolicies,
    createUserGroup: jest.fn(async () => ({})),
    GrantAccessToUserGroup: jest.fn(async () => ({})),
    ChangeAccessToUserGroup: jest.fn(async () => ({})),
    updateGroup: jest.fn(async () => ({})),
    // The caller administers every group (rights checks pass).
    getHighestRightForGroup: jest.fn(async (groupId) => ({
      rights: 'admin',
      user_group: { id: groupId },
    })),
    findUserPersonalGroup: jest.fn(async () => ({ id: 3 })),
  };
  const manifests = {
    checkPolicies: passThroughPolicies,
    createManifest: jest.fn(async () => ({})),
    updateManifest: jest.fn(async () => ({})),
    updateManifestJson: jest.fn(async () => ({})),
    updateAccessToManifest: jest.fn(async () => ({})),
    addManifestToGroup: jest.fn(async () => ({})),
    getHighestRightForManifest: jest.fn(async () => ({ rights: 'admin' })),
  };
  const medias = {
    checkPolicies: passThroughPolicies,
    createMedia: jest.fn(async () => ({})),
    updateMedia: jest.fn(async () => ({})),
    updateMediaGroupRelation: jest.fn(async () => ({})),
    addMediaToGroup: jest.fn(async () => ({})),
    getHighestRightForMedia: jest.fn(async () => ({ rights: 'admin' })),
  };
  const settings = {
    isAdmin: jest.fn(async () => true),
    set: jest.fn(async () => ({})),
    get: jest.fn(async () => null),
  };
  const annotationPages = { create: jest.fn(async () => [{ content: {} }]) };
  const metadata = { create: jest.fn(async () => ({})) };
  const metadataAccess = { check: jest.fn(async () => undefined) };
  const metadataFormats = { createMetadataFormat: jest.fn(async () => ({})) };
  const users = {
    updateUser: jest.fn(async () => ({})),
    recordLogin: jest.fn(async () => undefined),
    updateProfile: jest.fn(async () => ({})),
    // Same token version as the caller's token: no new token issued.
    findOne: jest.fn(async () => ({ id: USER, tokenVersion: 0 })),
  };
  const auth = { signIn: jest.fn(async () => ({})) };

  const userGroup = {
    id: 3,
    title: 'alice',
    ownerId: USER,
    description: 'personal group',
    type: 'personal',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
  const user = {
    id: USER,
    mail: 'alice@example.org',
    name: 'alice',
    _isAdmin: false,
    isEmailConfirmed: true,
  };
  /** Trimmed Mirador 4 workspace, as saved by the frontend. */
  const workspace = {
    companionWindows: {
      'cw-1': { id: 'cw-1', content: 'annotations', position: 'left' },
    },
    config: {
      annotation: { adapter: 'mmu', exportLocalStorageAnnotations: false },
      language: 'en',
    },
    elasticLayout: { 'window-1': { x: 0, y: 0, width: 400, height: 400 } },
    manifests: {
      'https://example.org/iiif/manifest.json': { id: 'x', isFetching: false },
    },
    windows: {
      'window-1': {
        id: 'window-1',
        manifestId: 'https://example.org/iiif/manifest.json',
        canvasId: 'https://example.org/iiif/canvas/1',
        companionWindowIds: ['cw-1'],
        '@context': 'kept as is',
      },
    },
    workspace: { type: 'mosaic', layout: 'window-1', draggingEnabled: true },
  };

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    // Manifest creation writes ./upload/<hash>/: keep it out of the repo.
    cwd = process.cwd();
    tmp = path.dirname(UPLOAD_FOLDER);
    process.chdir(tmp);

    const moduleRef = await Test.createTestingModule({
      imports: [noPlansModule],
      controllers: [
        LinkGroupProjectController,
        LinkUserGroupController,
        LinkManifestGroupController,
        LinkMediaGroupController,
        LinkMetadataFormatGroupController,
        SettingsController,
        AnnotationPageController,
        MetadataController,
        UsersController,
        AuthController,
      ],
      providers: [
        // Token revocation is covered by token-revocation.e2e-spec.ts.
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        { provide: LinkGroupProjectService, useValue: projects },
        { provide: ProjectAccessService, useValue: projects },
        { provide: LinkUserGroupService, useValue: groups },
        { provide: LinkManifestGroupService, useValue: manifests },
        { provide: LinkMediaGroupService, useValue: medias },
        { provide: LinkMetadataFormatGroupService, useValue: metadataFormats },
        { provide: SettingsService, useValue: settings },
        {
          provide: PublishPolicyService,
          useValue: { assertCanPublish: async () => undefined },
        },
        { provide: AnnotationPageService, useValue: annotationPages },
        { provide: MetadataService, useValue: metadata },
        { provide: MetadataAccessService, useValue: metadataAccess },
        { provide: UsersService, useValue: users },
        { provide: AuthService, useValue: auth },
        { provide: JwtService, useValue: {} },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = { sub: USER, user: 'alice', isEmailConfirmed: true };
          req.metadata = { action: 'update' };
          return true;
        },
      })
      // Same effect as the real interceptors, without fetching the media.
      .overrideInterceptor(MediaInterceptor)
      .useValue({
        intercept: (context: ExecutionContext, next: CallHandler) => {
          const req = context.switchToHttp().getRequest();
          req.body.processedManifest = {
            '@context': 'https://iiif.io/api/presentation/3/context.json',
            type: 'Manifest',
            items: [{ id: 'c1', type: 'Canvas' }],
          };
          req.body.hash = 'abc123';
          req.generatedManifestHash = 'abc123';
          return next.handle();
        },
      })
      .overrideInterceptor(MediaLinkInterceptor)
      .useValue({
        intercept: (context: ExecutionContext, next: CallHandler) => {
          const req = context.switchToHttp().getRequest();
          req.mediaTypes = 'image';
          req.generatedHash = 'def456';
          return next.handle();
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  beforeEach(() => jest.clearAllMocks());

  const lastArg = (fn: jest.Mock, index = 0) =>
    fn.mock.calls[fn.mock.calls.length - 1][index];

  describe('projects', () => {
    it('create keeps title, owner, workspace and metadata', async () => {
      const body = {
        title: 'My project',
        ownerId: USER,
        userWorkspace: workspace,
        metadata: { title: '', creator: '', subject: '' },
        lockedByUserId: 99,
      };
      await http().post('/link-group-project/project').send(body).expect(201);
      const dto = lastArg(projects.createProject);
      expect(dto).toEqual({
        title: 'My project',
        ownerId: USER,
        userWorkspace: workspace,
        metadata: { title: '', creator: '', subject: '' },
      });
    });

    it('update (save workspace) keeps the editable fields of the project', async () => {
      // SideDrawer.saveMiradorState: the whole project without rights/share.
      const project = {
        id: 12,
        title: 'My project',
        description: 'desc',
        thumbnailUrl: 'https://example.org/thumb.jpg',
        metadata: { title: 'My project' },
        noteTemplate: [{ id: 't1', title: 'T', content: '<p>x</p>' }],
        tags: ['a', 'b'],
        userWorkspace: workspace,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
        lockedAt: '2026-01-02T00:00:00.000Z',
        lockedByUserId: USER,
        ownerId: USER,
        snapShots: [],
      };
      await http()
        .patch('/link-group-project/updateProject')
        .send({ project })
        .expect(200);
      expect(lastArg(projects.updateProject)).toEqual({
        project: {
          id: 12,
          title: 'My project',
          description: 'desc',
          thumbnailUrl: 'https://example.org/thumb.jpg',
          metadata: { title: 'My project' },
          noteTemplate: [{ id: 't1', title: 'T', content: '<p>x</p>' }],
          tags: ['a', 'b'],
          userWorkspace: workspace,
        },
      });
    });

    it('update with rights and group (AllProjects) keeps them', async () => {
      await http()
        .patch('/link-group-project/updateProject')
        .send({
          project: { id: 12, title: 'Renamed' },
          group: userGroup,
          rights: GroupProjectRights.ADMIN,
        })
        .expect(200);
      const dto = lastArg(projects.updateProject);
      expect(dto.project).toEqual({ id: 12, title: 'Renamed' });
      expect(dto.group.id).toBe(3);
      expect(dto.rights).toBe(GroupProjectRights.ADMIN);
    });

    it('lock, snapshot', async () => {
      await http()
        .post('/link-group-project/project/lock')
        .send({ projectId: 12, lock: true })
        .expect(201);
      expect(projects.lockProject).toHaveBeenCalledWith(12, true, USER);

      await http()
        .post('/link-group-project/snapshot/')
        .send({
          title: 'Snapshot 1',
          projectId: 12,
          hash: '../x',
          creator: 'x',
        })
        .expect(201);
      expect(lastArg(projects.generateProjectSnapshot)).toEqual({
        title: 'Snapshot 1',
        projectId: 12,
        creatorId: USER,
      });
    });
  });

  describe('sharing', () => {
    it('project: add a group, change its rights', async () => {
      await http()
        .post('/link-group-project/project/add')
        .send({ projectId: 12, groupId: 4 })
        .expect(201);
      // No rights in the body: READER by default.
      expect(lastArg(projects.addProjectToGroup)).toEqual({
        projectId: 12,
        groupId: 4,
        rights: 'reader',
      });

      await http()
        .patch('/link-group-project/change-rights')
        .send({ projectId: 12, rights: GroupProjectRights.EDITOR, groupId: 4 })
        .expect(204);
      expect(lastArg(projects.updateAccessToProject)).toEqual({
        projectId: 12,
        rights: GroupProjectRights.EDITOR,
        groupId: 4,
      });
    });

    it('manifest and media: add a group, change its rights', async () => {
      await http()
        .post('/link-manifest-group/manifest/add')
        .send({ userGroupId: 4, manifestId: 5 })
        .expect(201);
      expect(lastArg(manifests.addManifestToGroup)).toEqual({
        userGroupId: 4,
        manifestId: 5,
        rights: 'reader',
      });
      await http()
        .patch('/link-manifest-group/relation')
        .send({ manifestId: 5, userGroupId: 4, rights: 'editor' })
        .expect(204);
      expect(lastArg(manifests.updateAccessToManifest)).toEqual({
        manifestId: 5,
        userGroupId: 4,
        rights: 'editor',
      });

      await http()
        .post('/link-media-group/media/add')
        .send({ mediasId: [8], userGroupId: 4 })
        .expect(201);
      expect(lastArg(medias.addMediaToGroup)).toEqual({
        mediasId: [8],
        userGroupId: 4,
        rights: 'reader',
      });
      await http()
        .patch('/link-media-group/relation')
        .send({ mediaId: 8, userGroupId: 4, rights: 'reader' })
        .expect(204);
      expect(medias.updateMediaGroupRelation).toHaveBeenCalledWith(
        8,
        4,
        'reader',
        USER,
      );
    });

    it('groups: create, add a user, change access, update', async () => {
      await http()
        .post('/link-user-group/group')
        .send({ title: 'team', ownerId: USER, user, type: 'personal' })
        .expect(201);
      const created = lastArg(groups.createUserGroup);
      // Owner and user come from the token, never from the body.
      expect(created).toEqual({
        title: 'team',
        ownerId: USER,
        type: undefined,
        user: { id: USER },
      });

      await http()
        .post('/link-user-group/access')
        .send({ userId: 9, user_groupId: 4 })
        .expect(201);
      expect(lastArg(groups.GrantAccessToUserGroup)).toEqual({
        userId: 9,
        user_groupId: 4,
        rights: 'reader',
      });

      await http()
        .patch('/link-user-group/change-access')
        .send({ rights: 'editor', userId: 9, groupId: 4 })
        .expect(200);
      expect(groups.ChangeAccessToUserGroup).toHaveBeenCalledWith(
        4,
        9,
        'editor',
        USER,
      );

      // AllGroups.updateGroup: the whole group without `shared`.
      await http()
        .patch('/link-user-group/update-group/')
        .send({
          ...userGroup,
          id: 4,
          title: 'team 2',
          description: 'new',
          thumbnailUrl: 'https://example.org/t.png',
          ownerId: 99,
          type: 'personal',
          rights: 'admin',
        })
        .expect(200);
      expect(lastArg(groups.updateGroup)).toEqual({
        id: 4,
        title: 'team 2',
        description: 'new',
        thumbnailUrl: 'https://example.org/t.png',
      });
    });
  });

  describe('manifests', () => {
    it('creation keeps the processed manifest and the hash set by the interceptor', async () => {
      await http()
        .post('/link-manifest-group/manifest/creation')
        .send({
          manifestMedias: [
            { media: [{ title: 'p1', value: 'https://example.org/p1.jpg' }] },
          ],
          title: 'New manifest',
          idCreator: USER,
          manifestThumbnail: '',
        })
        .expect(201);
      const dto = lastArg(manifests.createManifest);
      expect(dto).toMatchObject({
        title: 'New manifest',
        hash: 'abc123',
        idCreator: USER,
      });
      const written = JSON.parse(
        fs.readFileSync(path.join(tmp, 'upload/abc123', dto.path), 'utf8'),
      );
      expect(written.items).toEqual([{ id: 'c1', type: 'Canvas' }]);
    });

    it('link keeps url, path and title, drops hash', async () => {
      await http()
        .post('/link-manifest-group/manifest/link')
        .send({
          url: 'https://example.org/iiif/manifest.json',
          rights: 'admin',
          idCreator: USER,
          user_group: userGroup,
          path: 'https://example.org/iiif/manifest.json',
          title: 'Linked',
          hash: '../../etc',
        })
        .expect(201);
      expect(lastArg(manifests.createManifest)).toEqual({
        url: 'https://example.org/iiif/manifest.json',
        rights: 'admin',
        idCreator: USER,
        path: 'https://example.org/iiif/manifest.json',
        title: 'Linked',
        description: 'your manifest description',
        origin: 'link',
      });
    });

    it('update keeps the editable fields, updateJson keeps the JSON', async () => {
      await http()
        .patch('/link-manifest-group/manifest')
        .send({
          id: 5,
          title: 'T',
          description: 'D',
          thumbnailUrl: 'https://example.org/t.png',
          metadata: { title: 'T' },
          origin: 'upload',
          path: 'x.json',
          hash: 'other',
          url: null,
          idCreator: 99,
          created_at: '2026-01-01T00:00:00.000Z',
        })
        .expect(200);
      expect(lastArg(manifests.updateManifest)).toEqual({
        id: 5,
        title: 'T',
        description: 'D',
        thumbnailUrl: 'https://example.org/t.png',
        metadata: { title: 'T' },
      });

      const json = {
        '@context': 'https://iiif.io/api/presentation/3/context.json',
        id: 'https://example.org/m.json',
        type: 'Manifest',
        label: { en: ['M'] },
        items: [{ id: 'c1', type: 'Canvas', items: [] }],
      };
      await http()
        .patch('/link-manifest-group/manifest/updateJson')
        .send({ manifestId: 5, json, origin: 'upload', path: 'p', hash: 'h' })
        .expect(200);
      expect(manifests.updateManifestJson).toHaveBeenCalledWith(5, json);
    });
  });

  describe('medias', () => {
    it('link keeps url, creator and group', async () => {
      await http()
        .post('/link-media-group/media/link')
        .send({
          url: 'https://example.org/img.jpg',
          idCreator: USER,
          user_group: userGroup,
          path: '../../etc/passwd',
          metadata: { injected: true },
        })
        .expect(201);
      // The group is the one the rights check returned, not the body's copy.
      expect(lastArg(medias.createMedia)).toEqual({
        url: 'https://example.org/img.jpg',
        idCreator: USER,
        user_group: { id: userGroup.id },
        title: 'https://example.org/img.jpg',
        description: 'your media description',
        origin: 'link',
        mediaTypes: 'image',
        hash: 'def456',
      });
    });

    it('update keeps the editable fields', async () => {
      await http()
        .patch('/link-media-group/media')
        .send({
          id: 8,
          title: 'T',
          description: 'D',
          thumbnailUrl: 't',
          metadata: { a: 1 },
          tags: ['Codex', 'vol 1'],
          hash: 'other',
          path: 'p',
          origin: 'upload',
          mediaTypes: 'image',
          idCreator: 99,
        })
        .expect(200);
      expect(lastArg(medias.updateMedia)).toEqual({
        id: 8,
        title: 'T',
        description: 'D',
        thumbnailUrl: 't',
        metadata: { a: 1 },
        tags: ['Codex', 'vol 1'],
      });
    });

    it.each([
      ['not an array', 'Codex'],
      ['not strings', [1]],
      ['too long', ['x'.repeat(101)]],
    ])('update refuses tags that are %s (400)', async (_, tags) => {
      await http()
        .patch('/link-media-group/media')
        .send({ id: 8, tags })
        .expect(400);
    });
  });

  describe('annotations and metadata', () => {
    it('annotation page upsert keeps the whole page', async () => {
      const content = {
        id: 'https://example.org/iiif/canvas/1/annotationPage',
        type: 'AnnotationPage',
        items: [
          {
            id: 'a1',
            type: 'Annotation',
            motivation: 'commenting',
            body: [{ type: 'TextualBody', value: '<p>x</p>', purpose: 'x' }],
            target: 'https://example.org/iiif/canvas/1#xywh=0,0,1,1',
            maeData: {
              tags: ['t'],
              target: { svg: '<svg/>', fullCanvaXYWH: '0,0,1,1' },
              templateType: 'commentTemplate',
              textBody: { value: 'x' },
            },
          },
        ],
      };
      await http()
        .post('/annotation-page')
        .send({
          projectId: 12,
          annotationPageId: content.id,
          content,
        })
        .expect(201);
      expect(lastArg(annotationPages.create)).toEqual({
        projectId: 12,
        annotationPageId: content.id,
        content,
      });
    });

    it('metadata of an item, metadata format', async () => {
      const values = { title: 'T', 'dc:creator': 'me' };
      await http()
        .post('/metadata')
        .send({
          objectTypes: 'project',
          objectId: 12,
          metadataFormatTitle: 'Dublin Core',
          metadata: values,
          ownerId: USER,
        })
        .expect(201);
      expect(lastArg(metadata.create)).toEqual({
        objectTypes: 'project',
        objectId: 12,
        metadataFormatTitle: 'Dublin Core',
        metadata: values,
        ownerId: USER,
      });

      const format = [{ term: 'title', label: 'Title', definition: 'x' }];
      await http()
        .post('/link-metadata-format-group/')
        .send({ title: 'My format', metadata: format, creatorId: USER })
        .expect(201);
      expect(lastArg(metadataFormats.createMetadataFormat)).toEqual({
        title: 'My format',
        metadata: format,
        creatorId: USER,
      });
    });
  });

  describe('settings and user', () => {
    it('admin setting', async () => {
      await http()
        .post('/settings')
        .send({ key: 'MAX_UPLOAD_SIZE', value: '20' })
        .expect(201);
      expect(settings.set).toHaveBeenCalledWith('MAX_UPLOAD_SIZE', '20');
    });

    it('profile update keeps name, mail and passwords, drops server fields', async () => {
      await http()
        .patch('/users/update')
        .send({
          name: 'alice',
          mail: 'alice@example.org',
          oldPassword: 'old',
          newPassword: 'newpassword',
          confirmPassword: 'newpassword',
          isEmailConfirmed: true,
          loginCounter: 0,
          resetToken: 'x',
        })
        .expect(200);
      const dto = lastArg(users.updateProfile, 1);
      expect({ ...dto }).toEqual({
        name: 'alice',
        mail: 'alice@example.org',
        oldPassword: 'old',
        newPassword: 'newpassword',
        confirmPassword: 'newpassword',
      });
    });

    it('login keeps the impersonation token', async () => {
      await http()
        .post('/auth/login')
        .send({ mail: 'a@example.org', password: 'p', isImpersonate: 'tok' })
        .expect(200);
      expect(auth.signIn).toHaveBeenCalledWith(
        'a@example.org',
        'p',
        'tok',
        // Where the login came from, for the login history.
        expect.objectContaining({ ip: expect.any(String) }),
      );
    });
  });
});
