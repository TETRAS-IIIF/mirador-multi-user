// Upload-only helper; its jsdom dependency is ESM and these tests upload a
// plain text file.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: async () => undefined,
}));
// Media links are classified without fetching anything.
jest.mock('../src/utils/Custom_pipes/utils', () => ({
  ...jest.requireActual('../src/utils/Custom_pipes/utils'),
  isImage: async () => false,
  isVideo: async () => false,
  isYouTubeVideo: () => false,
  isPeerTubeVideo: async () => false,
}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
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
import { MediaController } from '../src/BaseEntities/media/media.controller';
import { ManifestController } from '../src/BaseEntities/manifest/manifest.controller';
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
 * Access control on reads, on identities taken from the body and on rights
 * changes, against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- access-control --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, controllers, services and SQL are real;
 * only services these routes do not use are stubbed.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('access control (e2e, real DB)', () => {
  const SECRET = 'e2e-access-secret';

  let app: INestApplication;
  let db: DataSource;
  let tokens: Record<string, string>;
  let cwd: string;
  let workDir: string;
  const users: Record<string, User> = {};
  const personal: Record<string, UserGroup> = {};
  let media: Media;
  let manifest: Manifest;
  let project: Project;
  let team: UserGroup;

  const NAMES = ['admin', 'editor', 'reader', 'outsider'];
  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);

  beforeAll(async () => {
    // Uploads land in ./upload: keep them out of the repository.
    cwd = process.cwd();
    workDir = path.dirname(UPLOAD_FOLDER);
    process.chdir(workDir);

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
        MediaController,
        ManifestController,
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
        { provide: SettingsService, useValue: { get: async () => null } },
        ...[
          PublishPolicyService,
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

    for (const name of ['admin', 'editor', 'reader'] as const) {
      await db
        .getRepository(LinkUserGroup)
        .save({ user: users[name], user_group: team, rights: name } as any);
    }
    // The team sees all three items as reader, so it can be searched.
    for (const [entity, key, item] of [
      [LinkMediaGroup, 'media', media],
      [LinkManifestGroup, 'manifest', manifest],
      [LinkGroupProject, 'project', project],
    ] as const) {
      await db
        .getRepository(entity as any)
        .save({ [key]: item, user_group: team, rights: 'reader' });
    }
    await resetLinks();
  }, 60000);

  afterAll(async () => {
    await app?.close();
    if (cwd) process.chdir(cwd);
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  /** Personal links of admin/editor/reader on each item, with their own rights. */
  async function resetLinks() {
    for (const [entity, key, item] of [
      [LinkMediaGroup, 'media', media],
      [LinkManifestGroup, 'manifest', manifest],
      [LinkGroupProject, 'project', project],
    ] as const) {
      const repo = db.getRepository(entity as any);
      for (const name of ['admin', 'editor', 'reader'] as const) {
        const where = {
          [key]: { id: item.id },
          user_group: { id: personal[name].id },
        };
        await repo.delete(where);
        await repo.save({
          [key]: item,
          user_group: personal[name],
          rights: name,
        });
      }
    }
  }

  describe('reads need a link to the group or item', () => {
    const reads = () => [
      { name: 'projects of a group', url: `/link-group-project/${team.id}` },
      {
        name: 'groups of a project',
        url: `/link-group-project/project/relation/${project.id}`,
      },
      {
        name: 'project search in a group',
        url: `/link-group-project/search/${team.id}/p`,
      },
      {
        name: 'groups of a media',
        url: `/link-media-group/media/${media.id}`,
      },
      {
        name: 'groups of a manifest',
        url: `/link-manifest-group/manifest/${manifest.id}`,
      },
      { name: 'media search in a group', url: `/media/search/${team.id}/m` },
      {
        name: 'manifest search in a group',
        url: `/manifest/search/${team.id}/f`,
      },
      {
        name: 'membership in a group',
        url: `/link-user-group/access/${users.admin.id}/${team.id}`,
      },
    ];

    it.each([0, 1, 2, 3, 4, 5, 6, 7])(
      'route %i: 401 / 403 / 200',
      async (i) => {
        const { name, url } = reads()[i];
        await http().get(url).expect(401);
        const refused = await as('outsider', http().get(url));
        expect([name, refused.status]).toEqual([name, 403]);
        const allowed = await as('reader', http().get(url));
        expect([name, allowed.status]).toEqual([name, 200]);
      },
    );

    it('returns the data to a member', async () => {
      const res = await as(
        'reader',
        http().get(`/link-group-project/project/relation/${project.id}`),
      ).expect(200);
      expect(res.body.length).toBeGreaterThanOrEqual(4);
      const search = await as(
        'reader',
        http().get(`/media/search/${team.id}/m`),
      ).expect(200);
      expect(search.body.map((m: any) => m.id)).toEqual([media.id]);
    });
  });

  describe('identity comes from the token, not the body', () => {
    it('POST /link-group-project/project owns the project to the caller', async () => {
      await http()
        .post('/link-group-project/project')
        .send({ title: 'x', metadata: {} })
        .expect(401);
      const res = await as(
        'outsider',
        http().post('/link-group-project/project'),
      )
        .send({
          id: project.id,
          title: 'hijack',
          ownerId: users.admin.id,
          metadata: {},
        })
        .expect(201);
      expect(res.body.project.id).not.toBe(project.id);
      expect(res.body.project.ownerId).toBe(users.outsider.id);
      expect(res.body.user_group.id).toBe(personal.outsider.id);
      const untouched = await db
        .getRepository(Project)
        .findOneBy({ id: project.id });
      expect(untouched.title).toBe('p');
      expect(untouched.ownerId).toBe(users.admin.id);
    });

    it('POST /link-user-group/group makes the caller the owner and admin', async () => {
      await http()
        .post('/link-user-group/group')
        .send({ title: 'g' })
        .expect(401);
      const res = await as('outsider', http().post('/link-user-group/group'))
        .send({
          id: team.id,
          title: 'hijack',
          ownerId: users.admin.id,
          user: { id: users.admin.id },
        })
        .expect(201);
      expect(res.body.id).not.toBe(team.id);
      expect(res.body.ownerId).toBe(users.outsider.id);
      const links = await db.getRepository(LinkUserGroup).find({
        where: { user_group: { id: res.body.id } },
        relations: { user: true },
      });
      expect(links.map((l) => [l.user.id, l.rights])).toEqual([
        [users.outsider.id, 'admin'],
      ]);
      const untouched = await db.getRepository(UserGroup).findOneBy({
        id: team.id,
      });
      expect(untouched.title).toBe('team');
    });

    it('POST /link-manifest-group/manifest/link records the caller as creator', async () => {
      await http()
        .post('/link-manifest-group/manifest/link')
        .send({ rights: 'admin', title: 'l' })
        .expect(401);
      await as('outsider', http().post('/link-manifest-group/manifest/link'))
        .send({ rights: 'admin', title: 'linked', idCreator: users.admin.id })
        .expect(201);
      const created = await db
        .getRepository(Manifest)
        .findOneBy({ title: 'linked' });
      expect(created.idCreator).toBe(users.outsider.id);
      const links = await db.getRepository(LinkManifestGroup).find({
        where: { manifest: { id: created.id } },
        relations: { user_group: true },
      });
      expect(links.map((l) => l.user_group.id)).toEqual([personal.outsider.id]);
    });

    describe('POST /link-media-group/media/link', () => {
      const send = (name: string | null, body: Record<string, any>) => {
        const req = http().post('/link-media-group/media/link');
        return (name ? as(name, req) : req).send({
          url: 'https://example.org/a.txt',
          ...body,
        });
      };
      const linksOf = async (title: string) => {
        const created = await db.getRepository(Media).findOneBy({ title });
        const links = await db.getRepository(LinkMediaGroup).find({
          where: { media: { id: created.id } },
          relations: { user_group: true },
        });
        return { created, groups: links.map((l) => l.user_group.id) };
      };

      it('401 without a token', async () => {
        await send(null, {}).expect(401);
      });

      it('refuses a group the caller is not in (403)', async () => {
        await send('outsider', { user_group: { id: team.id } }).expect(403);
      });

      it('refuses a group where the caller is only reader (403)', async () => {
        await send('reader', { user_group: { id: team.id } }).expect(403);
      });

      it('adds to a group the caller edits, as the caller', async () => {
        await send('editor', {
          url: 'https://example.org/team.txt',
          user_group: { id: team.id, title: 'forged' },
          idCreator: users.admin.id,
        }).expect(201);
        const { created, groups } = await linksOf(
          'https://example.org/team.txt',
        );
        expect(created.idCreator).toBe(users.editor.id);
        expect(created.metadata.creator).toBe('team');
        expect(groups).toEqual([team.id]);
      });

      it('defaults to the personal group', async () => {
        await send('outsider', { url: 'https://example.org/own.txt' }).expect(
          201,
        );
        const { created, groups } = await linksOf(
          'https://example.org/own.txt',
        );
        expect(created.idCreator).toBe(users.outsider.id);
        expect(groups).toEqual([personal.outsider.id]);
      });
    });

    describe('POST /link-media-group/media/upload', () => {
      const upload = (name: string | null, userGroup?: object) => {
        let req = http()
          .post('/link-media-group/media/upload')
          .attach('file', Buffer.from('hello'), {
            filename: 'note.txt',
            contentType: 'text/plain',
          });
        if (userGroup) req = req.field('user_group', JSON.stringify(userGroup));
        return name ? as(name, req) : req;
      };
      const uploadDirs = () =>
        fs.existsSync('upload') ? fs.readdirSync('upload') : [];

      it('401 without a token', async () => {
        await upload(null).expect(401);
      });

      it('refuses a foreign group (403) and drops the uploaded file', async () => {
        const before = uploadDirs();
        await upload('outsider', { id: team.id }).expect(403);
        expect(uploadDirs()).toEqual(before);
      });

      it('uploads to the personal group, as the caller', async () => {
        const res = await upload('reader', {
          id: personal.reader.id,
        }).expect(201);
        expect(res.body.user_group.id).toBe(personal.reader.id);
        const created = await db
          .getRepository(Media)
          .findOneBy({ id: res.body.media.id });
        expect(created.idCreator).toBe(users.reader.id);
      });
    });

    it('PATCH /link-user-group/updateLanguage only changes your own language', async () => {
      const url = (id: number) => `/link-user-group/updateLanguage/${id}`;
      await http()
        .patch(url(users.admin.id))
        .send({ preferredLanguage: 'fr' })
        .expect(401);
      await as('outsider', http().patch(url(users.admin.id)))
        .send({ preferredLanguage: 'fr' })
        .expect(403);
      const admin = await db
        .getRepository(User)
        .findOneBy({ id: users.admin.id });
      expect(admin.preferredLanguage).not.toBe('fr');
      await as('outsider', http().patch(url(users.outsider.id)))
        .send({ preferredLanguage: 'fr' })
        .expect(200);
      const outsider = await db
        .getRepository(User)
        .findOneBy({ id: users.outsider.id });
      expect(outsider.preferredLanguage).toBe('fr');
    });
  });

  describe('changing a link is capped by your own rights', () => {
    const routes = () => [
      {
        name: 'PATCH /link-media-group/relation',
        url: '/link-media-group/relation',
        entity: LinkMediaGroup,
        key: 'media',
        item: media,
        body: (groupId: number, rights: string) => ({
          mediaId: media.id,
          userGroupId: groupId,
          rights,
        }),
      },
      {
        name: 'PATCH /link-manifest-group/relation',
        url: '/link-manifest-group/relation',
        entity: LinkManifestGroup,
        key: 'manifest',
        item: manifest,
        body: (groupId: number, rights: string) => ({
          manifestId: manifest.id,
          userGroupId: groupId,
          rights,
        }),
      },
      {
        name: 'PATCH /link-group-project/change-rights',
        url: '/link-group-project/change-rights',
        entity: LinkGroupProject,
        key: 'project',
        item: project,
        body: (groupId: number, rights: string) => ({
          projectId: project.id,
          groupId,
          rights,
        }),
      },
    ];

    describe.each([0, 1, 2])('route %i', (i) => {
      const route = () => routes()[i];
      const rightsOf = async (name: string) => {
        const r = route();
        const link: any = await db.getRepository(r.entity as any).findOne({
          where: {
            [r.key]: { id: r.item.id },
            user_group: { id: personal[name].id },
          },
        });
        return link?.rights;
      };
      const patch = (who: string | null, target: string, rights: string) => {
        const req = http().patch(route().url);
        return (who ? as(who, req) : req).send(
          route().body(personal[target].id, rights),
        );
      };

      beforeEach(resetLinks);

      it('401 without a token', async () => {
        await patch(null, 'reader', 'editor').expect(401);
        expect(await rightsOf('reader')).toBe('reader');
      });

      it('403 for a user with no rights on the item', async () => {
        await patch('outsider', 'reader', 'editor').expect(403);
        expect(await rightsOf('reader')).toBe('reader');
      });

      it('403 for a reader', async () => {
        await patch('reader', 'reader', 'editor').expect(403);
        expect(await rightsOf('reader')).toBe('reader');
      });

      it('403 when an editor downgrades an admin', async () => {
        await patch('editor', 'admin', 'reader').expect(403);
        expect(await rightsOf('admin')).toBe('admin');
      });

      it('403 when an editor grants admin', async () => {
        await patch('editor', 'reader', 'admin').expect(403);
        expect(await rightsOf('reader')).toBe('reader');
      });

      it('an editor promotes a reader to editor', async () => {
        await patch('editor', 'reader', 'editor').expect(204);
        expect(await rightsOf('reader')).toBe('editor');
      });

      it('an admin downgrades an editor', async () => {
        await patch('admin', 'editor', 'reader').expect(204);
        expect(await rightsOf('editor')).toBe('reader');
      });

      it('404 for a group without access to the item', async () => {
        await patch('admin', 'outsider', 'reader').expect(404);
        expect(await rightsOf('outsider')).toBeUndefined();
      });
    });
  });

  describe('removing a link is capped by your own rights', () => {
    const routes = () => [
      {
        name: 'DELETE /link-media-group/media/:mediaId/:groupId',
        url: (groupId: number) =>
          `/link-media-group/media/${media.id}/${groupId}`,
        entity: LinkMediaGroup,
        key: 'media',
        item: media,
      },
      {
        name: 'DELETE /link-manifest-group/manifest/:manifestId/:groupId',
        url: (groupId: number) =>
          `/link-manifest-group/manifest/${manifest.id}/${groupId}`,
        entity: LinkManifestGroup,
        key: 'manifest',
        item: manifest,
      },
      {
        name: 'DELETE /link-group-project/project/:projectId/:groupId',
        url: (groupId: number) =>
          `/link-group-project/project/${project.id}/${groupId}`,
        entity: LinkGroupProject,
        key: 'project',
        item: project,
      },
    ];

    describe.each([0, 1, 2])('route %i', (i) => {
      const route = () => routes()[i];
      const rightsOf = async (name: string) => {
        const r = route();
        const link: any = await db.getRepository(r.entity as any).findOne({
          where: {
            [r.key]: { id: r.item.id },
            user_group: { id: personal[name].id },
          },
        });
        return link?.rights;
      };
      const remove = (who: string | null, target: string) => {
        const req = http().delete(route().url(personal[target].id));
        return who ? as(who, req) : req;
      };

      beforeEach(resetLinks);

      it('401 without a token', async () => {
        await remove(null, 'reader').expect(401);
        expect(await rightsOf('reader')).toBe('reader');
      });

      it('403 for a user with no rights on the item', async () => {
        await remove('outsider', 'reader').expect(403);
        expect(await rightsOf('reader')).toBe('reader');
      });

      it("403 when a reader removes someone else's access", async () => {
        await remove('reader', 'editor').expect(403);
        expect(await rightsOf('editor')).toBe('editor');
      });

      it('403 when an editor removes an admin', async () => {
        await remove('editor', 'admin').expect(403);
        expect(await rightsOf('admin')).toBe('admin');
      });

      it('an editor removes a reader', async () => {
        await remove('editor', 'reader').expect(200);
        expect(await rightsOf('reader')).toBeUndefined();
      });

      it('an admin removes an editor', async () => {
        await remove('admin', 'editor').expect(200);
        expect(await rightsOf('editor')).toBeUndefined();
      });

      it('a reader removes their own access', async () => {
        await remove('reader', 'reader').expect(200);
        expect(await rightsOf('reader')).toBeUndefined();
      });

      it('404 for a group without access to the item', async () => {
        await remove('admin', 'outsider').expect(404);
      });
    });
  });

  describe('removing a member from a group is capped by your own rights', () => {
    const memberRights = async (name: string) => {
      const link = await db.getRepository(LinkUserGroup).findOne({
        where: { user: { id: users[name].id }, user_group: { id: team.id } },
      });
      return link?.rights;
    };
    const remove = (who: string | null, target: string) => {
      const req = http().delete(
        `/link-user-group/remove-access/${team.id}/${users[target].id}`,
      );
      return who ? as(who, req) : req;
    };
    const restore = async (name: string) => {
      if (!(await memberRights(name))) {
        await db
          .getRepository(LinkUserGroup)
          .save({ user: users[name], user_group: team, rights: name } as any);
      }
    };

    afterEach(async () => {
      for (const name of ['admin', 'editor', 'reader']) await restore(name);
    });

    it('401 without a token', async () => {
      await remove(null, 'reader').expect(401);
    });

    it('403 for a non-member', async () => {
      await remove('outsider', 'reader').expect(403);
      expect(await memberRights('reader')).toBe('reader');
    });

    it('403 for a reader', async () => {
      await remove('reader', 'editor').expect(403);
      expect(await memberRights('editor')).toBe('editor');
    });

    it('403 when an editor removes an admin', async () => {
      await remove('editor', 'admin').expect(403);
      expect(await memberRights('admin')).toBe('admin');
    });

    it('an editor removes a reader', async () => {
      await remove('editor', 'reader').expect(200);
      expect(await memberRights('reader')).toBeUndefined();
    });

    it('an admin removes an editor', async () => {
      await remove('admin', 'editor').expect(200);
      expect(await memberRights('editor')).toBeUndefined();
    });
  });

  describe('PATCH /link-user-group/update-group', () => {
    const update = (who: string | null, body: Record<string, any>) => {
      const req = http().patch('/link-user-group/update-group');
      return (who ? as(who, req) : req).send({ id: team.id, ...body });
    };
    const reload = () => db.getRepository(UserGroup).findOneBy({ id: team.id });

    afterEach(async () => {
      await db.getRepository(UserGroup).update(team.id, {
        title: 'team',
        ownerId: users.admin.id,
        type: UserGroupTypes.MULTI_USER,
      });
    });

    it('401 without a token', async () => {
      await update(null, { title: 'x' }).expect(401);
    });

    it('403 for a non-member and for a reader', async () => {
      await update('outsider', { title: 'x' }).expect(403);
      await update('reader', { title: 'x' }).expect(403);
      expect((await reload()).title).toBe('team');
    });

    it('updates title and description, never the owner or the type', async () => {
      await update('editor', {
        title: 'renamed',
        description: 'd',
        ownerId: users.editor.id,
        type: UserGroupTypes.PERSONAL,
      }).expect(200);
      const group = await reload();
      expect(group.title).toBe('renamed');
      expect(group.description).toBe('d');
      expect(group.ownerId).toBe(users.admin.id);
      expect(group.type).toBe(UserGroupTypes.MULTI_USER);
    });
  });

  describe('manifest files are written in a folder chosen by the server', () => {
    const victimHash = 'a'.repeat(40);
    const victimFile = () =>
      path.join(workDir, 'upload', victimHash, 'victim.json');

    beforeAll(() => {
      fs.mkdirSync(path.dirname(victimFile()), { recursive: true });
      fs.writeFileSync(victimFile(), '{"victim":true}');
    });

    const create = (who: string | null, body: Record<string, any>) => {
      const req = http().post('/link-manifest-group/manifest/creation');
      return (who ? as(who, req) : req).send({
        manifestMedias: [],
        manifestThumbnail: '',
        ...body,
      });
    };

    it('401 without a token', async () => {
      await create(null, { title: 'victim' }).expect(401);
    });

    it('POST /manifest/creation ignores a hash sent in the body', async () => {
      await create('outsider', {
        title: 'victim',
        hash: victimHash,
      }).expect(201);
      expect(fs.readFileSync(victimFile(), 'utf8')).toBe('{"victim":true}');
      const created = await db.getRepository(Manifest).findOne({
        where: { title: 'victim', idCreator: users.outsider.id },
      });
      expect(created.hash).toMatch(/^[0-9a-f]{40}$/);
      expect(created.hash).not.toBe(victimHash);
      const written = path.join(workDir, 'upload', created.hash, created.path);
      expect(JSON.parse(fs.readFileSync(written, 'utf8')).type).toBe(
        'Manifest',
      );
    });

    it('POST /manifest/creation keeps a title with ../ inside the folder', async () => {
      await create('outsider', { title: '../../escape' }).expect(201);
      const created = await db.getRepository(Manifest).findOne({
        where: { title: '../../escape' },
      });
      const written = path.resolve(
        workDir,
        'upload',
        created.hash,
        created.path,
      );
      expect(path.dirname(written)).toBe(
        path.resolve(workDir, 'upload', created.hash),
      );
      expect(fs.existsSync(written)).toBe(true);
    });

    it('POST /manifest/link ignores hash and origin from the body', async () => {
      await as('outsider', http().post('/link-manifest-group/manifest/link'))
        .send({
          rights: 'admin',
          title: 'linked-with-hash',
          path: 'victim.json',
          hash: victimHash,
          origin: manifestOrigin.UPLOAD,
        })
        .expect(201);
      const created = await db
        .getRepository(Manifest)
        .findOneBy({ title: 'linked-with-hash' });
      expect(created.hash).toBeNull();
      expect(created.origin).toBe(manifestOrigin.LINK);
    });
  });

  describe('refused actions answer 403 instead of a 2xx with an error body', () => {
    it('POST /link-group-project/project/lock by a reader', async () => {
      await as('reader', http().post('/link-group-project/project/lock'))
        .send({ projectId: project.id, lock: true })
        .expect(403);
    });

    it('PATCH /link-media-group/media by a reader', async () => {
      await as('reader', http().patch('/link-media-group/media'))
        .send({ id: media.id, title: 'hijack' })
        .expect(403);
      const unchanged = await db.getRepository(Media).findOneBy({
        id: media.id,
      });
      expect(unchanged.title).toBe('m');
    });

    it('DELETE /link-manifest-group/manifest/:id by an editor', async () => {
      await as(
        'editor',
        http().delete(`/link-manifest-group/manifest/${manifest.id}`),
      ).expect(403);
      expect(
        await db.getRepository(Manifest).findOneBy({ id: manifest.id }),
      ).not.toBeNull();
    });

    it('GET /link-user-group/users/:groupId by a non-member', async () => {
      await as(
        'outsider',
        http().get(`/link-user-group/users/${team.id}`),
      ).expect(403);
    });
  });
});
