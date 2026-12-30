// Upload-only helper; its jsdom dependency is ESM and the list routes never
// reach it.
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
import { SnapshotService } from '../src/BaseEntities/snapshot/snapshot.service';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { mediaOrigin, manifestOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { globalValidationPipeOptions } from '../src/config/validation';

/**
 * Paging, search, sort and filters of the project, manifest and media lists,
 * against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- paged-lists
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('paged lists (e2e, real DB)', () => {
  const SECRET = 'e2e-paged-lists-secret';

  let app: INestApplication;
  let db: DataSource;
  const tokens: Record<string, string> = {};
  const users: Record<string, User> = {};
  const personal: Record<string, UserGroup> = {};

  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);
  const projectsUrl = (name = 'alice') =>
    `/link-group-project/user/projects/${users[name].id}`;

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
      ],
      providers: [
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
          SettingsService,
          EmailServerService,
          LinkMetadataFormatGroupService,
          SnapshotService,
          AnnotationPageService,
          MetadataService,
          PublishPolicyService,
        ].map((provide) => ({ ...stub, provide })),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);

    const jwt = moduleRef.get(JwtService);
    for (const name of ['alice', 'bob']) {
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

    // Alice owns 23 projects, 3 of them tagged; Bob shares 2 with her.
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    const own = async (
      owner: string,
      title: string,
      n: number,
      extra: Partial<Project> = {},
    ) => {
      const project = await db.getRepository(Project).save({
        title,
        ownerId: users[owner].id,
        ...extra,
      });
      await db.query(
        'UPDATE project SET updated_at = ?, created_at = ? WHERE id = ?',
        [day(n), day(n), project.id],
      );
      await db.getRepository(LinkGroupProject).save({
        project,
        user_group: personal[owner],
        rights: 'admin',
      } as any);
      return project;
    };
    for (let n = 1; n <= 20; n++) await own('alice', `Project ${n}`, n);
    await own('alice', 'Códice Mendoza', 21, { tags: ['aztec', 'tribute'] });
    await own('alice', 'Codex Xolotl', 22, { tags: ['aztec'] });
    await own('alice', 'Florentine', 23, { tags: ['teaching'] });
    for (const [title, n] of [
      ['Shared atlas', 24],
      ['Shared codex', 25],
    ] as const) {
      const project = await own('bob', title, n);
      await db.getRepository(LinkGroupProject).save({
        project,
        user_group: personal.alice,
        rights: 'reader',
      } as any);
    }

    for (const [title, type, origin] of [
      ['Photo', mediaTypes.IMAGE, mediaOrigin.UPLOAD],
      ['Interview', mediaTypes.VIDEO, mediaOrigin.LINK],
      ['Song', mediaTypes.AUDIO, mediaOrigin.UPLOAD],
    ] as const) {
      const media = await db.getRepository(Media).save({
        title,
        description: '',
        idCreator: users.alice.id,
        origin,
        mediaTypes: type,
      });
      await db.getRepository(LinkMediaGroup).save({
        media,
        user_group: personal.alice,
        rights: 'admin',
      } as any);
    }

    for (const [title, origin] of [
      ['Linked manifest', manifestOrigin.LINK],
      ['Created manifest', manifestOrigin.CREATE],
    ] as const) {
      const manifest = await db.getRepository(Manifest).save({
        title,
        description: '',
        idCreator: users.alice.id,
        origin,
      });
      await db.getRepository(LinkManifestGroup).save({
        manifest,
        user_group: personal.alice,
        rights: 'admin',
      } as any);
    }
  }, 60000);

  afterAll(async () => {
    await app?.close();
  });

  describe('access', () => {
    it.each([
      projectsUrl,
      () => '/link-media-group/medias?page=1',
      () => '/link-manifest-group/manifests?page=1',
    ])('refuses a request without a token (%#)', async (url) => {
      await http().get(url()).expect(401);
    });

    it("refuses another user's project list, paged or not", async () => {
      await as('bob', http().get(projectsUrl('alice'))).expect(403);
      await as('bob', http().get(`${projectsUrl('alice')}?page=1`)).expect(403);
    });
  });

  describe('old answer kept', () => {
    it('answers the whole array without paging parameters', async () => {
      const res = await as('alice', http().get(projectsUrl())).expect(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body).toHaveLength(25);
    });
  });

  describe('projects', () => {
    it('pages by last update, newest first, and reports the total', async () => {
      const res = await as(
        'alice',
        http().get(`${projectsUrl()}?page=1&size=10`),
      ).expect(200);
      expect(res.body).toMatchObject({ total: 25, page: 1, size: 10 });
      expect(res.body.items).toHaveLength(10);
      expect(res.body.items[0].title).toBe('Shared codex');
      expect(res.body.tags).toEqual(['aztec', 'teaching', 'tribute']);

      const last = await as(
        'alice',
        http().get(`${projectsUrl()}?page=3&size=10`),
      ).expect(200);
      expect(last.body.items.map((p) => p.title)).toEqual([
        'Project 5',
        'Project 4',
        'Project 3',
        'Project 2',
        'Project 1',
      ]);
    });

    it('serves the last page when the page asked for is past the end', async () => {
      const res = await as(
        'alice',
        http().get(`${projectsUrl()}?page=40&size=10`),
      ).expect(200);
      expect(res.body.page).toBe(3);
      expect(res.body.items).toHaveLength(5);
    });

    it('searches title and tags, ignoring case and accents', async () => {
      const res = await as(
        'alice',
        http().get(`${projectsUrl()}?page=1&q=CODICE`),
      ).expect(200);
      expect(res.body.items.map((p) => p.title)).toEqual(['Códice Mendoza']);

      const byTag = await as(
        'alice',
        http().get(`${projectsUrl()}?page=1&q=teaching`),
      ).expect(200);
      expect(byTag.body.items.map((p) => p.title)).toEqual(['Florentine']);
    });

    it('filters by owner and tags, and sorts by title', async () => {
      const shared = await as(
        'alice',
        http().get(`${projectsUrl()}?page=1&owner=shared&sort=title`),
      ).expect(200);
      expect(shared.body.items.map((p) => p.title)).toEqual([
        'Shared atlas',
        'Shared codex',
      ]);
      expect(shared.body.items.every((p) => p.shared)).toBe(true);

      const tagged = await as(
        'alice',
        http().get(`${projectsUrl()}?page=1&owner=mine&tags=aztec&sort=title`),
      ).expect(200);
      expect(tagged.body.items.map((p) => p.title)).toEqual([
        'Codex Xolotl',
        'Códice Mendoza',
      ]);
    });

    it('filters by update date', async () => {
      const res = await as(
        'alice',
        http().get(
          `${projectsUrl()}?page=1&updatedFrom=2026-01-24&updatedTo=2026-01-25`,
        ),
      ).expect(200);
      expect(res.body.total).toBe(2);
    });

    it.each([
      'sort=password',
      'dir=up',
      'owner=everyone',
      'size=abc',
      'page=0',
      'page=-1',
      'q=a&q=b',
      'updatedFrom=yesterday',
    ])('refuses a malformed query: %s', async (query) => {
      await as('alice', http().get(`${projectsUrl()}?${query}`)).expect(400);
    });

    it('caps the page size at 100', async () => {
      const res = await as(
        'alice',
        http().get(`${projectsUrl()}?size=5000`),
      ).expect(200);
      expect(res.body.size).toBe(100);
    });
  });

  describe('medias and manifests', () => {
    it('filters medias by type', async () => {
      const res = await as(
        'alice',
        http().get(
          '/link-media-group/medias?page=1&type=video,audio&sort=title',
        ),
      ).expect(200);
      expect(res.body.items.map((m) => m.title)).toEqual(['Interview', 'Song']);
      expect(res.body.total).toBe(2);
    });

    it('filters manifests by origin', async () => {
      const res = await as(
        'alice',
        http().get('/link-manifest-group/manifests?page=1&origin=create'),
      ).expect(200);
      expect(res.body.items.map((m) => m.title)).toEqual(['Created manifest']);
    });

    it('keeps the old answers without paging parameters', async () => {
      const medias = await as(
        'alice',
        http().get('/link-media-group/medias'),
      ).expect(200);
      expect(medias.body).toHaveLength(3);
      const manifests = await as(
        'alice',
        http().get('/link-manifest-group/manifests'),
      ).expect(200);
      expect(manifests.body).toHaveLength(2);
    });
  });
});
