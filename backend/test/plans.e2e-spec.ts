// Upload-only helper; its jsdom dependency is ESM and the sharing routes
// never reach it.
jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-plans-'));
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: path.join(dir, 'upload'),
  };
});
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: async () => undefined,
}));

import { Test } from '@nestjs/testing';
import {
  INestApplication,
  ValidationPipe,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { LinkMediaGroupController } from '../src/LinkModules/link-media-group/link-media-group.controller';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { LinkMediaGroup } from '../src/LinkModules/link-media-group/entities/link-media-group.entity';
import { LinkManifestGroupController } from '../src/LinkModules/link-manifest-group/link-manifest-group.controller';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkManifestGroup } from '../src/LinkModules/link-manifest-group/entities/link-manifest-group.entity';
import { LinkGroupProjectController } from '../src/LinkModules/link-group-project/link-group-project.controller';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { LinkGroupProjectService } from '../src/LinkModules/link-group-project/link-group-project.service';
import { LinkGroupProject } from '../src/LinkModules/link-group-project/entities/link-group-project.entity';
import { LinkUserGroupController } from '../src/LinkModules/link-user-group/link-user-group.controller';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { MediaService } from '../src/BaseEntities/media/media.service';
import { ManifestService } from '../src/BaseEntities/manifest/manifest.service';
import { ProjectService } from '../src/BaseEntities/project/project.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { SnapshotService } from '../src/BaseEntities/snapshot/snapshot.service';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
import { TokenVersionService } from '../src/token-version/token-version.service';

import * as fs from 'fs';
import { UPLOAD_FOLDER } from '../src/utils/constants';
import { Snapshot } from '../src/BaseEntities/snapshot/entities/snapshot.entity';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { PLAN_LIMITS } from '../src/plans/plans';
import { PlansModule } from '../src/plans/plans.module';
import { PlansService } from '../src/plans/plans.service';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { SubscriptionCheckService } from '../src/subscription-check/subscription-check.service';

jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: (content: string) => content,
}));

/**
 * Limits of the plans (src/plans) through the real routes, against a real
 * MariaDB; only the subscription app's answers are faked:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- plans
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('plan limits (e2e, real DB)', () => {
  const SECRET = 'e2e-plans-secret';

  let app: INestApplication;
  let db: DataSource;
  let tokens: Record<string, string>;
  const users: Record<string, User> = {};
  const personal: Record<string, UserGroup> = {};
  let media: Media;
  let project: Project;
  let team: UserGroup;

  /** What the subscription app answers; no entry: it is down. */
  const plans: Record<string, 'free' | 'pro' | 'max'> = {};

  const NAMES = ['admin', 'editor', 'reader', 'outsider', 'target'];
  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const stub = { provide: undefined, useValue: {} };
    const moduleRef = await Test.createTestingModule({
      imports: [
        SubscriptionCheckModule,
        PlansModule,
        JwtModule.register({}),
        TypeOrmModule.forRoot({
          type: 'mariadb',
          host: process.env.DB_HOST ?? 'db',
          port: Number(process.env.E2E_DB_PORT ?? 3306),
          username: process.env.DB_USER,
          password: process.env.DB_PASS,
          database: DATABASE,
          entities: [path.join(__dirname, '../src/**/*.entity.ts')],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([
          LinkMediaGroup,
          LinkManifestGroup,
          LinkGroupProject,
          LinkUserGroup,
          User,
          UserGroup,
          Media,
          Manifest,
          Project,
        ]),
      ],
      controllers: [
        LinkMediaGroupController,
        LinkManifestGroupController,
        LinkGroupProjectController,
        LinkUserGroupController,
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
        PublishPolicyService,
        {
          provide: SettingsService,
          useValue: {
            get: async (key: string) =>
              key === SettingKeys.ALLOW_PUBLISH ? 'true' : '1000',
          },
        },
        LinkMediaGroupService,
        LinkManifestGroupService,
        LinkGroupProjectService,
        ProjectAccessService,
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        MediaService,
        ManifestService,
        ProjectService,
        ...[
          EmailServerService,
          LinkMetadataFormatGroupService,
          SnapshotService,
          AnnotationPageService,
          MetadataService,
        ].map((provide) => ({ ...stub, provide })),
      ],
    })
      .overrideProvider(SubscriptionCheckService)
      .useValue({
        plansEnabled: () => true,
        isEnabled: () => true,
        checkToken: async () => undefined,
        planFor: async (mail: string) => {
          const plan = plans[mail.split('@')[0]];
          if (!plan) throw new ServiceUnavailableException();
          return plan;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();
    db = moduleRef.get(DataSource);

    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const name of NAMES) {
      const user = await db.getRepository(User).save({
        mail: `${name}@example.org`,
        name,
        password: 'x',
        isEmailConfirmed: true,
      });
      users[name] = user;
      personal[name] = await db.getRepository(UserGroup).save({
        title: name,
        ownerId: user.id,
        type: UserGroupTypes.PERSONAL,
      });
      await db.getRepository(LinkUserGroup).save({
        user,
        user_group: personal[name],
        rights: 'admin' as any,
      });
      tokens[name] = await jwt.signAsync(
        { sub: user.id, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }

    media = await db.getRepository(Media).save({
      title: 'm',
      description: 'm',
      idCreator: users.admin.id,
      origin: mediaOrigin.LINK,
      mediaTypes: mediaTypes.IMAGE,
    });
    project = await db.getRepository(Project).save({
      title: 'p',
      ownerId: users.admin.id,
    });
    team = await db.getRepository(UserGroup).save({
      title: 'team',
      ownerId: users.admin.id,
      type: UserGroupTypes.MULTI_USER,
    });
    // The owner is an admin of their project, media and group.
    const rights = 'admin' as any;
    await db
      .getRepository(LinkGroupProject)
      .save({ project, user_group: personal.admin, rights });
    await db
      .getRepository(LinkMediaGroup)
      .save({ media, user_group: personal.admin, rights });
    await db
      .getRepository(LinkUserGroup)
      .save({ user: users.admin, user_group: team, rights });
  }, 60000);

  afterAll(async () => {
    await app?.close();
    fs.rmSync(path.dirname(UPLOAD_FOLDER), { recursive: true, force: true });
  });

  const post = (name: string, url: string, body: object) =>
    as(name, http().post(url)).send(body);
  const refused = (
    res: request.Response,
    limit: string,
    max: number | null,
  ) => {
    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({ code: 'PLAN_LIMIT', limit, max });
  };
  const share = (groupId: number) =>
    post('admin', '/link-group-project/project/add', {
      projectId: project.id,
      groupId,
      rights: 'reader',
    });

  beforeEach(async () => {
    Object.assign(plans, {
      admin: 'free',
      editor: 'free',
      reader: 'free',
      outsider: 'pro',
      target: 'max',
    });
  });

  it('projects: 3 on Free, no limit on Pro', async () => {
    const create = (name: string) =>
      post(name, '/link-group-project/project', { title: 't', metadata: {} });
    for (let i = 0; i < 3; i++) {
      expect((await create('reader')).status).toBe(201);
    }
    refused(await create('reader'), 'projects', 3);
    const own = await db
      .getRepository(Project)
      .findOne({ where: { ownerId: users.reader.id } });
    refused(
      await post(
        'reader',
        `/link-group-project/project/duplicate/${own.id}`,
        {},
      ),
      'projects',
      3,
    );
    expect(
      await db
        .getRepository(Project)
        .count({ where: { ownerId: users.reader.id } }),
    ).toBe(3);
    for (let i = 0; i < 4; i++) {
      expect((await create('outsider')).status).toBe(201);
    }
  });

  it('sharing: 2 other people on Free, counted once over projects, media and groups', async () => {
    expect((await share(personal.editor.id)).status).toBe(201);
    // The same person again, through a media: still one.
    expect(
      (
        await post('admin', '/link-media-group/media/add', {
          mediasId: [media.id],
          userGroupId: personal.editor.id,
          rights: 'reader',
        })
      ).status,
    ).toBe(201);
    // A second one, through a group of the owner.
    expect(
      (
        await post('admin', '/link-user-group/access', {
          user_groupId: team.id,
          userId: users.reader.id,
          rights: 'reader',
        })
      ).status,
    ).toBe(201);
    refused(await share(personal.outsider.id), 'people', 2);
    refused(
      await post('admin', '/link-user-group/access', {
        user_groupId: team.id,
        userId: users.outsider.id,
        rights: 'reader',
      }),
      'people',
      2,
    );
    // Someone already reached can still get more.
    expect((await share(team.id)).status).toBe(201);

    plans.admin = 'pro';
    expect((await share(personal.outsider.id)).status).toBe(201);
    // Back to Free: what was shared stays, nobody new.
    plans.admin = 'free';
    expect(
      await db
        .getRepository(LinkGroupProject)
        .count({ where: { user_group: { id: personal.outsider.id } } }),
    ).toBeGreaterThan(0);
    refused(await share(personal.target.id), 'people', 2);
  });

  it('publishing: 1 project on Free, which can be published again', async () => {
    const service = app.get(PlansService);
    const [first, second] = await db.getRepository(Project).save([
      { title: 'a', ownerId: users.editor.id },
      { title: 'b', ownerId: users.editor.id },
    ]);
    await service.assertCanPublish(first.id);
    await db.getRepository(Snapshot).save({
      title: 's',
      hash: 'h',
      creator: 'editor',
      project: first,
    } as any);
    await service.assertCanPublish(first.id);
    await expect(service.assertCanPublish(second.id)).rejects.toMatchObject({
      response: { code: 'PLAN_LIMIT', limit: 'publishedProjects', max: 1 },
    });
    plans.editor = 'max';
    await service.assertCanPublish(second.id);
  });

  describe('files', () => {
    const { storageBytes, fileBytes } = PLAN_LIMITS.free;
    const upload = (name: string, bytes: number) =>
      as(name, http().post('/link-media-group/media/upload')).attach(
        'file',
        Buffer.alloc(bytes, 'a'),
        { filename: 'a.html', contentType: 'text/html' },
      );
    const folders = () => fs.readdirSync(UPLOAD_FOLDER);
    beforeAll(() => {
      Object.assign(PLAN_LIMITS.free, { storageBytes: 5000, fileBytes: 3000 });
    });
    afterAll(() => {
      Object.assign(PLAN_LIMITS.free, { storageBytes, fileBytes });
    });

    it('refuses a file over the plan, and one that would fill the storage', async () => {
      expect((await upload('editor', 2500)).status).toBe(201);
      const kept = folders();
      refused(await upload('editor', 3500), 'fileBytes', 3000);
      refused(await upload('editor', 2900), 'storageBytes', 5000);
      // Nothing is left of the refused files.
      expect(folders()).toEqual(kept);
      // A paid plan has room for both.
      expect((await upload('outsider', 3500)).status).toBe(201);

      const row = await db
        .getRepository(Media)
        .findOne({ where: { idCreator: users.editor.id } });
      const service = app.get(PlansService);
      await expect(
        service.assertCanReplaceFile(row.id, 100, 200),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanReplaceFile(row.id, -2600, 2600),
      ).rejects.toMatchObject({ response: { limit: 'storageBytes' } });
    });
  });

  it('subscription app down: new content waits, administrators are not limited', async () => {
    delete plans.reader;
    const create = () =>
      post('reader', '/link-group-project/project', {
        title: 't',
        metadata: {},
      });
    expect((await create()).status).toBe(503);
    const service = app.get(PlansService);
    expect(await service.planForProfile(users.reader)).toBe('unknown');
    await db.getRepository(User).update(users.reader.id, { _isAdmin: true });
    expect((await create()).status).toBe(201);
    expect(
      await service.planForProfile({ ...users.reader, _isAdmin: true }),
    ).toBe('max');
  });

  it('API access: Pro and Max only', async () => {
    const service = app.get(PlansService);
    await expect(service.assertApiAccess(users.editor)).rejects.toMatchObject({
      response: { code: 'PLAN_LIMIT', limit: 'apiAccess' },
    });
    await expect(
      service.assertCanCreateApiToken(users.editor.id),
    ).rejects.toThrow();
    await service.assertApiAccess(users.outsider);
    await service.assertCanCreateApiToken(users.target.id);
  });
});
