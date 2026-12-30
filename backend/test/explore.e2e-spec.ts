import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as path from 'path';
import sharp from 'sharp';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { LinkGroupProjectService } from '../src/LinkModules/link-group-project/link-group-project.service';
import { LinkGroupProject } from '../src/LinkModules/link-group-project/entities/link-group-project.entity';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Snapshot } from '../src/BaseEntities/snapshot/entities/snapshot.entity';
import { SnapshotContent } from '../src/BaseEntities/snapshot/entities/snapshot-content.entity';
import { SnapshotModeration } from '../src/BaseEntities/snapshot/entities/snapshot-moderation.enum';
import { Setting } from '../src/BaseEntities/setting/Entities/setting.entity';
import { Metadata } from '../src/BaseEntities/metadata/entities/metadata.entity';
import { MetadataFormat } from '../src/BaseEntities/metadata-format/entities/metadata-format.entity';
import { Annotation } from '../src/BaseEntities/annotation/entities/annotation.entity';
import { AnnotationBatch } from '../src/BaseEntities/annotation/entities/annotation-batch.entity';
import { AnnotationPage } from '../src/BaseEntities/annotation-page/entities/annotation-page.entity';
import { AnnotationRejection } from '../src/BaseEntities/annotation/entities/annotation-rejection.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { ProjectService } from '../src/BaseEntities/project/project.service';
import { SnapshotService } from '../src/BaseEntities/snapshot/snapshot.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { DatabaseService } from '../src/BaseEntities/database/database.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { ManifestMetadataWriter } from '../src/BaseEntities/metadata/manifest-metadata-writer.service';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { AnnotationService } from '../src/BaseEntities/annotation/annotation.service';
import { RealtimeEventService } from '../src/realtime/realtime-event.service';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { ExploreController } from '../src/explore/explore.controller';
import { ExploreService } from '../src/explore/explore.service';
import { SnapshotCardService } from '../src/explore/snapshot-card.service';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { ObjectTypes } from '../src/enum/ObjectTypes';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { UPLOAD_FOLDER } from '../src/utils/constants';

jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-explore-'));
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: path.join(dir, 'upload'),
  };
});

// The real first values, minus those that come only from env vars this test
// does not set (a setting cannot be stored without a value).
jest.mock('../src/BaseEntities/setting/utils.setting', () => {
  const actual = jest.requireActual(
    '../src/BaseEntities/setting/utils.setting',
  );
  return {
    ...actual,
    requiredSettings: Object.fromEntries(
      Object.entries(actual.requiredSettings).filter(
        ([, value]) => value !== undefined,
      ),
    ),
  };
});

/**
 * Explore: the public listing and the owner's card routes, against a real
 * MariaDB (FULLTEXT search, JSON tags):
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- explore
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, controllers, settings and SQL are real.
 * Snapshot content rows (written by the snapshot routes of part 3) are
 * created here through the repository.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('Explore (e2e, real DB)', () => {
  const SECRET = 'e2e-explore-secret';

  let app: INestApplication;
  let db: DataSource;
  let imageServer: http.Server;
  let imageOrigin: string;
  let png: Buffer;
  let tokens: Record<string, string>;
  const users: Record<string, User> = {};
  let projectId: number;

  const api = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);

  const setSetting = (key: string, value: string) =>
    db.getRepository(Setting).update({ key }, { value });
  const exploreOn = async () => {
    await setSetting('ALLOW_PUBLISH', 'true');
    await setSetting('EXPLORE_ENABLED', 'true');
  };

  let hashCounter = 0;
  const snapshot = async (extra: Partial<Snapshot> = {}, content = true) => {
    hashCounter += 1;
    const saved = await db.getRepository(Snapshot).save({
      title: `Snapshot ${hashCounter}`,
      hash: `hash${hashCounter}abc`,
      creator: 'owner',
      project: { id: projectId },
      ...extra,
    } as Snapshot);
    if (content) {
      await db.getRepository(SnapshotContent).insert({
        snapshotId: saved.id,
        workspace: '{"workspace":{}}',
        size: 16,
        thumbnail: null,
      });
    }
    return saved;
  };
  const cardUrl = (id: number | string) => `/explore/snapshots/${id}/card`;

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    png = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: '#c33' },
    })
      .png()
      .toBuffer();

    // Stands for the project's image server. Its origin is CADDY_URL, which
    // safeFetch accepts although it is on the loopback address.
    imageServer = http.createServer((req, res) => {
      if (req.url === '/thumb.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(png);
      } else {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) =>
      imageServer.listen(0, '127.0.0.1', resolve),
    );
    imageOrigin = `http://127.0.0.1:${(imageServer.address() as AddressInfo).port}`;
    process.env.CADDY_URL = imageOrigin;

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
          LinkGroupProject,
          LinkUserGroup,
          User,
          UserGroup,
          Project,
          Snapshot,
          SnapshotContent,
          Setting,
          Metadata,
          Annotation,
          AnnotationBatch,
          AnnotationPage,
          AnnotationRejection,
        ]),
      ],
      controllers: [ExploreController],
      providers: [
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        ExploreService,
        SnapshotCardService,
        LinkGroupProjectService,
        ProjectAccessService,
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        ProjectService,
        SnapshotService,
        SettingsService,
        PublishPolicyService,
        AnnotationPageService,
        AnnotationService,
        // Realtime broadcasting is covered by realtime.e2e-spec.ts.
        {
          provide: RealtimeEventService,
          useValue: {
            record: async () => null,
            recordStandalone: async () => null,
            broadcast: () => undefined,
          },
        },
        MetadataService,
        ...[
          DatabaseService,
          EmailServerService,
          LinkMetadataFormatGroupService,
          ManifestMetadataWriter,
        ].map((provide) => ({ ...stub, provide })),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);

    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const name of ['owner', 'stranger']) {
      const user = await db.getRepository(User).save({
        mail: `${name}@example.org`,
        name,
        password: 'x',
        isEmailConfirmed: true,
        _isAdmin: false,
      });
      users[name] = user;
      const group = await db.getRepository(UserGroup).save({
        title: name,
        ownerId: user.id,
        type: UserGroupTypes.PERSONAL,
      });
      await db.getRepository(LinkUserGroup).save({
        user,
        user_group: group,
        rights: 'admin' as any,
      });
      tokens[name] = await jwt.signAsync(
        { sub: user.id, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }
    const { project } = await app.get(LinkGroupProjectService).createProject({
      title: 'Codex project',
      ownerId: users.owner.id,
      userWorkspace: { windows: {} },
      metadata: {},
    } as any);
    projectId = project.id;
    await db.getRepository(Project).save({
      id: projectId,
      description: 'An annotated codex',
      tags: ['maps', 'history'],
      thumbnailUrl: `${imageOrigin}/thumb.png`,
      userWorkspace: {
        manifests: {
          m: {
            json: {
              id: 'https://example.org/m',
              rights: 'http://creativecommons.org/licenses/by/4.0/',
              items: [],
            },
          },
        },
      },
    });
    const format = await db.getRepository(MetadataFormat).save({
      title: 'Dublin Core',
      creatorId: users.owner.id,
      metadata: [{ term: 'date' }, { term: 'publisher' }, { term: 'creator' }],
    });
    await db.getRepository(Metadata).save({
      objectType: ObjectTypes.PROJECT,
      objectId: projectId,
      metadataFormat: format,
      metadata: { date: '1540', publisher: 'BnF', creator: 'Ana Ruiz' },
    });
  }, 60000);

  afterAll(async () => {
    await app?.close();
    await new Promise((resolve) => imageServer?.close(resolve));
    fs.rmSync(path.dirname(UPLOAD_FOLDER), { recursive: true, force: true });
  });

  describe('public listing', () => {
    it('answers 404 while Explore is off (default), and when publishing is off', async () => {
      const settings = await db.getRepository(Setting).find();
      expect(settings.find((s) => s.key === 'EXPLORE_ENABLED')?.value).toBe(
        'false',
      );
      await api().get('/explore').expect(404);

      await setSetting('EXPLORE_ENABLED', 'true');
      await setSetting('ALLOW_PUBLISH', 'false');
      try {
        await api().get('/explore').expect(404);
      } finally {
        await setSetting('ALLOW_PUBLISH', 'true');
        await setSetting('EXPLORE_ENABLED', 'false');
      }
    });

    it('lists only listed snapshots left ok by admins, newest first, without content', async () => {
      await exploreOn();
      const older = await snapshot({
        title: 'Older atlas',
        description: 'Maps of rivers',
        listed: true,
        publishedAt: new Date('2026-01-01T00:00:00Z'),
        tags: ['maps'],
        authorName: 'Ana',
      });
      const newer = await snapshot({
        title: 'Newer codex',
        description: 'Tribute lists of the valley',
        listed: true,
        publishedAt: new Date('2026-02-01T00:00:00Z'),
        tags: ['history', 'codex'],
      });
      await snapshot({ title: 'Link only codex', description: 'x' });
      await snapshot({
        title: 'Unlisted codex',
        description: 'x',
        listed: true,
        publishedAt: new Date(),
        moderation: SnapshotModeration.UNLISTED,
      });
      await snapshot({
        title: 'Taken down codex',
        description: 'x',
        listed: true,
        publishedAt: new Date(),
        moderation: SnapshotModeration.TAKEN_DOWN,
      });

      const res = await api().get('/explore').expect(200);
      expect(res.headers['cache-control']).toBe('public, max-age=60');
      expect(res.body.total).toBe(2);
      expect(res.body.items.map((c: any) => c.hash)).toEqual([
        newer.hash,
        older.hash,
      ]);
      const card = res.body.items[1];
      expect(card).toEqual({
        hash: older.hash,
        title: 'Older atlas',
        description: 'Maps of rivers',
        authorName: 'Ana',
        tags: ['maps'],
        period: null,
        institution: null,
        rights: null,
        publishedAt: '2026-01-01T00:00:00.000Z',
        thumbnailUrl: expect.stringMatching(
          new RegExp(`^/snapshots/${older.hash}/thumbnail\\?v=\\d+$`),
        ),
      });
      expect(JSON.stringify(res.body)).not.toContain('workspace');
      expect(JSON.stringify(res.body)).not.toContain('"id"');
    });

    it('searches with FULLTEXT (prefixes), LIKE for short words, and filters by tag', async () => {
      const titles = async (query: Record<string, string>) =>
        (await api().get('/explore').query(query).expect(200)).body.items.map(
          (c: any) => c.title,
        );
      expect(await titles({ q: 'river' })).toEqual(['Older atlas']);
      expect(await titles({ q: 'COD' })).toEqual(['Newer codex']);
      expect(await titles({ q: 'tribute valley' })).toEqual(['Newer codex']);
      expect(await titles({ q: 'tribute rivers' })).toEqual([]);
      expect(await titles({ q: 'at' })).toEqual(['Older atlas']);
      expect(await titles({ q: 'unlisted' })).toEqual([]);
      expect(await titles({ tag: 'history' })).toEqual(['Newer codex']);
      expect(await titles({ tag: 'his' })).toEqual([]);
      expect(await titles({ q: '+(-*"' })).toHaveLength(2);
      expect(await titles({ q: "' OR 1=1 --" })).toEqual([]);
      expect(await titles({ tag: '") OR 1=1 --' })).toEqual([]);
    });

    it('pages results', async () => {
      const res = await api().get('/explore').query({ page: '2' }).expect(200);
      expect(res.body).toMatchObject({ items: [], total: 2, page: 2 });
    });

    it.each([
      ['page=0'],
      ['page=abc'],
      ['page=99999'],
      ['q=a&q=b'],
      ['tag=a&tag=b'],
      [`q=${'x'.repeat(201)}`],
    ])('refuses ?%s with 400', async (qs) => {
      await api().get(`/explore?${qs}`).expect(400);
    });
  });

  describe('owner card', () => {
    it('needs a token, rights on the project, and an existing numeric id', async () => {
      const s = await snapshot();
      await api().get(cardUrl(s.id)).expect(401);
      await as('stranger', api().get(cardUrl(s.id))).expect(403);
      await as(
        'stranger',
        api().patch(cardUrl(s.id)).send({ period: 'x' }),
      ).expect(403);
      await as(
        'stranger',
        api().put(`/explore/snapshots/${s.id}/listing`).send({ listed: false }),
      ).expect(403);
      await as(
        'stranger',
        api().get(`/explore/snapshots/${s.id}/thumbnail`),
      ).expect(403);
      await as('owner', api().get(cardUrl(999999))).expect(404);
      await as('owner', api().get(cardUrl('abc'))).expect(404);
      await as('owner', api().get(cardUrl('1%20OR%201'))).expect(404);
      await as('owner', api().get(cardUrl(s.id))).expect(200);
    });

    it('offers the project values while card fields are empty', async () => {
      const s = await snapshot({ description: 'Saved description' });
      const res = await as('owner', api().get(cardUrl(s.id))).expect(200);
      expect(res.body.card).toEqual({
        description: 'Saved description',
        tags: ['maps', 'history'],
        period: '1540',
        institution: 'BnF',
        authorName: 'Ana Ruiz',
        rights: 'http://creativecommons.org/licenses/by/4.0/',
      });
      expect(res.body.defaulted).toEqual([
        'tags',
        'period',
        'institution',
        'authorName',
        'rights',
      ]);
      expect(res.body).toMatchObject({
        listed: false,
        hasContent: true,
        hasThumbnail: false,
        thumbnailUrl: null,
        exploreEnabled: true,
        thumbnailCandidates: [`${imageOrigin}/thumb.png`],
      });
      // Nothing was written by reading.
      const stored = await db.getRepository(Snapshot).findOneBy({ id: s.id });
      expect(stored?.period).toBeNull();
    });

    it('saves the card, drops unknown fields and refuses bad values', async () => {
      const s = await snapshot();
      const res = await as(
        'owner',
        api()
          .patch(cardUrl(s.id))
          .send({
            title: 'Renamed',
            description: '  A codex  ',
            tags: ['a', 'a', ' b '],
            period: '',
            listed: true,
            moderation: 'ok',
            publishedAt: '2020-01-01',
            hash: 'other',
          }),
      ).expect(200);
      expect(res.body.title).toBe('Renamed');
      expect(res.body.card.description).toBe('A codex');
      expect(res.body.card.tags).toEqual(['a', 'b']);
      const stored = await db.getRepository(Snapshot).findOneBy({ id: s.id });
      expect(stored).toMatchObject({
        title: 'Renamed',
        description: 'A codex',
        tags: ['a', 'b'],
        period: null,
        listed: false,
        publishedAt: null,
        hash: s.hash,
      });

      for (const body of [
        { description: 'x'.repeat(5001) },
        { tags: 'maps' },
        { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) },
        { tags: ['x'.repeat(51)] },
        { rights: { a: 1 } },
        { title: '' },
      ]) {
        await as('owner', api().patch(cardUrl(s.id)).send(body)).expect(400);
      }
    });

    it('refuses card edits while publishing is off', async () => {
      const s = await snapshot();
      await setSetting('ALLOW_PUBLISH', 'false');
      try {
        await as(
          'owner',
          api().patch(cardUrl(s.id)).send({ period: 'x' }),
        ).expect(403);
      } finally {
        await setSetting('ALLOW_PUBLISH', 'true');
      }
    });
  });

  describe('thumbnail', () => {
    it('answers 409 while the snapshot has no stored content', async () => {
      const s = await snapshot({}, false);
      await as(
        'owner',
        api()
          .post(`/explore/snapshots/${s.id}/thumbnail`)
          .attach('file', png, { filename: 'a.png', contentType: 'image/png' }),
      ).expect(409);
      const card = await as('owner', api().get(cardUrl(s.id))).expect(200);
      expect(card.body.hasContent).toBe(false);
    });

    it('stores an uploaded image as a small webp', async () => {
      const s = await snapshot();
      const res = await as(
        'owner',
        api()
          .post(`/explore/snapshots/${s.id}/thumbnail`)
          .attach('file', png, { filename: 'a.png', contentType: 'image/png' }),
      ).expect(200);
      expect(res.body.hasThumbnail).toBe(true);
      expect(res.body.thumbnailUrl).toMatch(
        new RegExp(`^/explore/snapshots/${s.id}/thumbnail\\?v=\\d+$`),
      );

      const image = await as(
        'owner',
        api().get(`/explore/snapshots/${s.id}/thumbnail`),
      )
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(image.headers['content-type']).toBe('image/webp');
      const meta = await sharp(image.body as Buffer).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: 640, height: 427 });
    });

    it('refuses a file that is not an image, or not readable', async () => {
      const s = await snapshot();
      await as(
        'owner',
        api()
          .post(`/explore/snapshots/${s.id}/thumbnail`)
          .attach('file', Buffer.from('hello'), {
            filename: 'a.txt',
            contentType: 'text/plain',
          }),
      ).expect(400);
      await as(
        'owner',
        api()
          .post(`/explore/snapshots/${s.id}/thumbnail`)
          .attach('file', Buffer.from('not a png'), {
            filename: 'a.png',
            contentType: 'image/png',
          }),
      ).expect(422);
      await as(
        'owner',
        api().post(`/explore/snapshots/${s.id}/thumbnail`),
      ).expect(400);
    });

    it('downloads one of the project images, and only those', async () => {
      const s = await snapshot();
      for (const url of [
        'http://169.254.169.254/latest/meta-data/',
        `${imageOrigin}/other.png`,
        'file:///etc/passwd',
      ]) {
        await as(
          'owner',
          api().post(`/explore/snapshots/${s.id}/thumbnail/url`).send({ url }),
        ).expect(400);
      }
      await as(
        'owner',
        api()
          .post(`/explore/snapshots/${s.id}/thumbnail/url`)
          .send({ url: ['a'] }),
      ).expect(400);

      const res = await as(
        'owner',
        api()
          .post(`/explore/snapshots/${s.id}/thumbnail/url`)
          .send({ url: `${imageOrigin}/thumb.png` }),
      ).expect(200);
      expect(res.body.hasThumbnail).toBe(true);
      const row = await db
        .getRepository(SnapshotContent)
        .findOneBy({ snapshotId: s.id });
      expect((await sharp(row!.thumbnail!).metadata()).format).toBe('webp');
    });
  });

  describe('listing in Explore', () => {
    const listing = (id: number, body: object, who = 'owner') =>
      as(who, api().put(`/explore/snapshots/${id}/listing`).send(body));

    it('needs Explore on', async () => {
      const s = await snapshot();
      await setSetting('EXPLORE_ENABLED', 'false');
      try {
        const res = await listing(s.id, {
          listed: true,
          termsAccepted: true,
        }).expect(403);
        expect(res.body.message).toBe('Explore is disabled on this instance');
      } finally {
        await setSetting('EXPLORE_ENABLED', 'true');
      }
    });

    it('needs a description, a thumbnail and the terms', async () => {
      const s = await snapshot();
      const res = await listing(s.id, { listed: true }).expect(400);
      expect(res.body.missing).toEqual(['description', 'thumbnail', 'terms']);
      await listing(s.id, { listed: 'yes' }).expect(400);
      await listing(s.id, {}).expect(400);
    });

    it('lists, keeps the first publication date, unlists even when Explore is off', async () => {
      const s = await snapshot({
        title: 'Ready snapshot',
        description: 'Ready',
      });
      await as(
        'owner',
        api()
          .post(`/explore/snapshots/${s.id}/thumbnail`)
          .attach('file', png, { filename: 'a.png', contentType: 'image/png' }),
      ).expect(200);

      const missingTerms = await listing(s.id, { listed: true }).expect(400);
      expect(missingTerms.body.missing).toEqual(['terms']);

      const listed = await listing(s.id, {
        listed: true,
        termsAccepted: true,
      }).expect(200);
      expect(listed.body.listed).toBe(true);
      expect(listed.body.termsAcceptedAt).toBeTruthy();
      const firstPublished = listed.body.publishedAt;
      expect(firstPublished).toBeTruthy();

      const page = await api()
        .get('/explore')
        .query({ q: 'ready' })
        .expect(200);
      expect(page.body.items.map((c: any) => c.hash)).toEqual([s.hash]);

      // A listed card keeps its description.
      await as(
        'owner',
        api().patch(cardUrl(s.id)).send({ description: '' }),
      ).expect(400);

      await setSetting('EXPLORE_ENABLED', 'false');
      try {
        const off = await listing(s.id, { listed: false }).expect(200);
        expect(off.body.listed).toBe(false);
      } finally {
        await setSetting('EXPLORE_ENABLED', 'true');
      }
      const gone = await api()
        .get('/explore')
        .query({ q: 'ready' })
        .expect(200);
      expect(gone.body.items).toEqual([]);

      // Terms were accepted once: listing again needs nothing more.
      const again = await listing(s.id, { listed: true }).expect(200);
      expect(again.body.publishedAt).toBe(firstPublished);
    });
  });
});
