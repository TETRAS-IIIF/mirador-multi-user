// Upload-only helper; its jsdom dependency is ESM and the sharing routes
// never reach it.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: async () => undefined,
}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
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
import { mediaOrigin, manifestOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Sharing an item (media, manifest, project, group) against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- share-rights
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, controllers, services and SQL are real;
 * only services these routes do not use are stubbed.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('sharing rights (e2e, real DB)', () => {
  const SECRET = 'e2e-share-secret';

  let app: INestApplication;
  let db: DataSource;
  let tokens: Record<string, string>;
  const users: Record<string, User> = {};
  const personal: Record<string, UserGroup> = {};
  let media: Media;
  let manifest: Manifest;
  let project: Project;
  let team: UserGroup;

  const NAMES = ['admin', 'editor', 'reader', 'outsider', 'target'];
  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);

  const rowsFor = (entity: any, where: Record<string, any>) =>
    db.getRepository(entity).find({ where, relations: { user_group: true } });

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const stub = { provide: undefined, useValue: {} };
    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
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
          PublishPolicyService,
          SettingsService,
          EmailServerService,
          LinkMetadataFormatGroupService,
          SnapshotService,
          AnnotationPageService,
          MetadataService,
        ].map((provide) => ({ ...stub, provide })),
      ],
    }).compile();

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
    manifest = await db.getRepository(Manifest).save({
      title: 'f',
      description: 'f',
      idCreator: users.admin.id,
      origin: manifestOrigin.LINK,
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

    const holders = {
      admin: 'admin',
      editor: 'editor',
      reader: 'reader',
    } as const;
    for (const [name, rights] of Object.entries(holders)) {
      const user_group = personal[name];
      await db
        .getRepository(LinkMediaGroup)
        .save({ media, user_group, rights } as any);
      await db
        .getRepository(LinkManifestGroup)
        .save({ manifest, user_group, rights } as any);
      await db
        .getRepository(LinkGroupProject)
        .save({ project, user_group, rights } as any);
      await db
        .getRepository(LinkUserGroup)
        .save({ user: users[name], user_group: team, rights } as any);
    }
  }, 60000);

  afterAll(async () => {
    await app?.close();
  });

  /** One sharing route, described so the same cases run on each. */
  const routes = [
    {
      name: 'POST /link-media-group/media/add',
      url: '/link-media-group/media/add',
      body: (rights?: string, groupId = personal.target.id) => ({
        mediasId: [media.id],
        userGroupId: groupId,
        ...(rights ? { rights } : {}),
      }),
      rows: () =>
        rowsFor(LinkMediaGroup, {
          media: { id: media.id },
          user_group: { id: personal.target.id },
        }),
    },
    {
      name: 'POST /link-manifest-group/manifest/add',
      url: '/link-manifest-group/manifest/add',
      body: (rights?: string, groupId = personal.target.id) => ({
        manifestId: manifest.id,
        userGroupId: groupId,
        ...(rights ? { rights } : {}),
      }),
      rows: () =>
        rowsFor(LinkManifestGroup, {
          manifest: { id: manifest.id },
          user_group: { id: personal.target.id },
        }),
    },
    {
      name: 'POST /link-group-project/project/add',
      url: '/link-group-project/project/add',
      body: (rights?: string, groupId = personal.target.id) => ({
        projectId: project.id,
        groupId,
        ...(rights ? { rights } : {}),
      }),
      rows: () =>
        rowsFor(LinkGroupProject, {
          project: { id: project.id },
          user_group: { id: personal.target.id },
        }),
    },
    {
      name: 'POST /link-user-group/access',
      url: '/link-user-group/access',
      // Here the "item" is the team and the grantee a user.
      body: (rights?: string, userId = users.target.id) => ({
        user_groupId: team.id,
        userId,
        ...(rights ? { rights } : {}),
      }),
      rows: () =>
        rowsFor(LinkUserGroup, {
          user: { id: users.target.id },
          user_group: { id: team.id },
        }),
    },
  ];

  describe.each(routes)('$name', (route) => {
    const rights = async () =>
      (await route.rows()).map((r: any) => r.rights).sort();

    beforeEach(async () => {
      const rows = await route.rows();
      if (rows.length) await db.getRepository(rows[0].constructor).remove(rows);
    });

    it('refuses a request without a token (401)', async () => {
      await http().post(route.url).send(route.body()).expect(401);
      expect(await rights()).toEqual([]);
    });

    it('refuses a user with no rights on the item (403)', async () => {
      await as('outsider', http().post(route.url))
        .send(route.body('admin'))
        .expect(403);
      expect(await rights()).toEqual([]);
    });

    it('refuses a reader (403)', async () => {
      await as('reader', http().post(route.url)).send(route.body()).expect(403);
      expect(await rights()).toEqual([]);
    });

    it('refuses an editor granting admin (403)', async () => {
      await as('editor', http().post(route.url))
        .send(route.body('admin'))
        .expect(403);
      expect(await rights()).toEqual([]);
    });

    it('lets an editor share as reader by default', async () => {
      await as('editor', http().post(route.url)).send(route.body()).expect(201);
      expect(await rights()).toEqual(['reader']);
    });

    it('lets an editor grant editor', async () => {
      await as('editor', http().post(route.url))
        .send(route.body('editor'))
        .expect(201);
      expect(await rights()).toEqual(['editor']);
    });

    it('lets an admin grant admin', async () => {
      await as('admin', http().post(route.url))
        .send(route.body('admin'))
        .expect(201);
      expect(await rights()).toEqual(['admin']);
    });

    it.each([
      ['reader', 'editor', 'editor'],
      ['admin', 'reader', 'admin'],
      ['editor', 'editor', 'editor'],
    ])(
      'sharing as %s then %s leaves a single right: %s',
      async (first, second, expected) => {
        for (const right of [first, second]) {
          await as('admin', http().post(route.url))
            .send(route.body(right))
            .expect(201);
        }
        expect(await rights()).toEqual([expected]);
      },
    );

    it('makes a single row when shared several times at once', async () => {
      await Promise.all(
        ['reader', 'editor', 'admin', 'reader', 'editor'].map((right) =>
          as('admin', http().post(route.url))
            .send(route.body(right))
            .expect(201),
        ),
      );
      expect(await rights()).toEqual(['admin']);
    });

    it('refuses unknown rights (400)', async () => {
      await as('admin', http().post(route.url))
        .send(route.body('owner'))
        .expect(400);
      expect(await rights()).toEqual([]);
    });

    it('answers 404 when the grantee does not exist', async () => {
      await as('admin', http().post(route.url))
        .send(route.body(undefined, 999999))
        .expect(404);
    });
  });

  it('lowers and removes the access to a project shared twice', async () => {
    const pair = {
      project: { id: project.id },
      user_group: { id: personal.target.id },
    };
    await db.getRepository(LinkGroupProject).delete(pair as any);
    const share = (rights: string) =>
      as('admin', http().post('/link-group-project/project/add'))
        .send({ projectId: project.id, groupId: personal.target.id, rights })
        .expect(201);
    await share('admin');
    await share('editor');

    await as('admin', http().patch('/link-group-project/change-rights'))
      .send({
        projectId: project.id,
        groupId: personal.target.id,
        rights: 'reader',
      })
      .expect(204);
    expect(
      (await rowsFor(LinkGroupProject, pair)).map((r: any) => r.rights),
    ).toEqual(['reader']);

    await as(
      'admin',
      http().delete(
        `/link-group-project/project/${project.id}/${personal.target.id}`,
      ),
    ).expect(200);
    expect(await rowsFor(LinkGroupProject, pair)).toEqual([]);
  });

  describe('updating a project along with the rights of a group', () => {
    const own = (name: 'admin' | 'editor') => ({
      project: { id: project.id },
      user_group: { id: personal[name].id },
    });
    const update = (
      caller: 'admin' | 'editor',
      group: 'admin' | 'editor',
      rights: string,
      title: string,
    ) =>
      as(caller, http().patch('/link-group-project/updateProject')).send({
        project: { id: project.id, title },
        group: { id: personal[group].id },
        rights,
      });
    const saved = async (name: 'admin' | 'editor') => ({
      rights: (await rowsFor(LinkGroupProject, own(name))).map(
        (r: any) => r.rights,
      ),
      title: (
        await db.getRepository(Project).findOneByOrFail({ id: project.id })
      ).title,
    });

    it.each([
      ['raise their own right', 'editor', 'admin'],
      ['lower an admin', 'admin', 'reader'],
    ] as const)('an editor cannot %s', async (_what, group, rights) => {
      const before = await saved(group);
      await update('editor', group, rights, 'refused').expect(403);
      expect(await saved(group)).toEqual(before);
    });

    it('an editor saves a project with the right they have', async () => {
      await update('editor', 'editor', 'editor', 'renamed').expect(200);
      expect(await saved('editor')).toEqual({
        rights: ['editor'],
        title: 'renamed',
      });
    });

    it('an admin changes the right of someone else', async () => {
      await update('admin', 'editor', 'reader', 'renamed').expect(200);
      expect((await saved('editor')).rights).toEqual(['reader']);
      await update('admin', 'editor', 'editor', 'renamed').expect(200);
      expect((await saved('editor')).rights).toEqual(['editor']);
    });
  });

  it('an editor cannot promote a group member to admin', async () => {
    await db.getRepository(LinkUserGroup).save({
      user: users.target,
      user_group: team,
      rights: 'reader',
    } as any);
    await as('editor', http().patch('/link-user-group/change-access'))
      .send({ groupId: team.id, userId: users.target.id, rights: 'admin' })
      .expect(403);
    const rows = await rowsFor(LinkUserGroup, {
      user: { id: users.target.id },
      user_group: { id: team.id },
    });
    expect(rows.map((r: any) => r.rights)).toEqual(['reader']);
  });
});
