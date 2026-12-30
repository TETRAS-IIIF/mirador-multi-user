import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { LinkGroupProjectController } from '../src/LinkModules/link-group-project/link-group-project.controller';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { LinkGroupProjectService } from '../src/LinkModules/link-group-project/link-group-project.service';
import { LinkGroupProject } from '../src/LinkModules/link-group-project/entities/link-group-project.entity';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Snapshot } from '../src/BaseEntities/snapshot/entities/snapshot.entity';
import { Setting } from '../src/BaseEntities/setting/Entities/setting.entity';
import { Metadata } from '../src/BaseEntities/metadata/entities/metadata.entity';
import { Annotation } from '../src/BaseEntities/annotation/entities/annotation.entity';
import { AnnotationBatch } from '../src/BaseEntities/annotation/entities/annotation-batch.entity';
import { AnnotationPage } from '../src/BaseEntities/annotation-page/entities/annotation-page.entity';
import { AnnotationRejection } from '../src/BaseEntities/annotation/entities/annotation-rejection.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { ProjectService } from '../src/BaseEntities/project/project.service';
import { SnapshotService } from '../src/BaseEntities/snapshot/snapshot.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingsController } from '../src/BaseEntities/setting/setting.controller';
import { DatabaseService } from '../src/BaseEntities/database/database.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { ManifestMetadataWriter } from '../src/BaseEntities/metadata/manifest-metadata-writer.service';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { AnnotationService } from '../src/BaseEntities/annotation/annotation.service';
import { RealtimeEventService } from '../src/realtime/realtime-event.service';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { UPLOAD_FOLDER } from '../src/utils/constants';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { throttlerOptions } from '../src/config/throttle';
import { SnapshotContent } from '../src/BaseEntities/snapshot/entities/snapshot-content.entity';
import { SnapshotModeration } from '../src/BaseEntities/snapshot/entities/snapshot-moderation.enum';
import { SnapshotPublicController } from '../src/BaseEntities/snapshot/snapshot-public.controller';
import { SnapshotPublicService } from '../src/BaseEntities/snapshot/snapshot-public.service';
import { databaseStore, processAll } from '../src/snapshot-storage/cli';

jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-snapshots-'));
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
 * Snapshots stored in the database and served by GET /snapshots/:hash
 * (root_repo_claude#37), against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- snapshot-public
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, throttling, controllers, settings,
 * snapshot services and SQL are real; only services these routes do not use
 * are stubbed.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('snapshots in the database (e2e, real DB)', () => {
  const SECRET = 'e2e-snapshots-secret';

  let app: INestApplication;
  let db: DataSource;
  let tokens: Record<string, string>;
  const users: Record<string, User> = {};
  let projectId: number;
  let ownerGroupId: number;

  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);

  const setSetting = (key: string, value: string) =>
    db.getRepository(Setting).update({ key }, { value });
  const setPublish = (value: string) => setSetting('ALLOW_PUBLISH', value);

  const createSnapshot = (title = 'Snap') =>
    as(
      'owner',
      http().post('/link-group-project/snapshot/').send({ title, projectId }),
    );
  const content = (snapshotId: number) =>
    db.getRepository(SnapshotContent).findOneBy({ snapshotId });

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const stub = { provide: undefined, useValue: {} };
    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
        JwtModule.register({}),
        ThrottlerModule.forRoot(throttlerOptions({ JWT_SECRET: SECRET })),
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
      controllers: [
        LinkGroupProjectController,
        SettingsController,
        SnapshotPublicController,
      ],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        // Token revocation is covered by token-revocation.e2e-spec.ts.
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        LinkGroupProjectService,
        ProjectAccessService,
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        ProjectService,
        SnapshotService,
        SnapshotPublicService,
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
    for (const name of ['owner', 'other']) {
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
      if (name === 'owner') ownerGroupId = group.id;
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
      title: 'Published',
      ownerId: users.owner.id,
      userWorkspace: { windows: {}, catalog: [{ manifestId: 'https://x/m' }] },
      metadata: {},
    } as any);
    projectId = project.id;
  }, 60000);

  afterAll(async () => {
    delete process.env.SNAPSHOT_MAX_SIZE_MB;
    await app?.close();
    fs.rmSync(path.dirname(UPLOAD_FOLDER), { recursive: true, force: true });
  });

  it('stores a new snapshot in the database, not as a file', async () => {
    const { body } = await createSnapshot().expect(201);
    const stored = await content(body.id);
    expect(stored).not.toBeNull();
    expect(stored!.size).toBe(Buffer.byteLength(stored!.workspace, 'utf8'));
    expect(JSON.parse(stored!.workspace).workspace.catalog).toEqual([
      { manifestId: 'https://x/m' },
    ]);
    expect(fs.existsSync(path.join(UPLOAD_FOLDER, body.hash))).toBe(false);
    expect(body).not.toHaveProperty('workspace');
  });

  it('serves it without login, as stored, with cache headers', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const stored = await content(snapshot.id);
    const res = await http().get(`/snapshots/${snapshot.hash}`).expect(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.headers.etag).toMatch(/^"w-\d+-\d+"$/);
    expect(res.text).toBe(stored!.workspace);
    expect(res.body.workspace).toBeTruthy();
  });

  it('answers 304 to a second read with the ETag', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const first = await http().get(`/snapshots/${snapshot.hash}`).expect(200);
    const second = await http()
      .get(`/snapshots/${snapshot.hash}`)
      .set('If-None-Match', first.headers.etag)
      .expect(304);
    expect(second.text).toBe('');
    // A change of the snapshot row gives a new ETag.
    await db
      .getRepository(Snapshot)
      .update(snapshot.id, { updated_at: new Date(Date.now() + 5000) });
    await http()
      .get(`/snapshots/${snapshot.hash}`)
      .set('If-None-Match', first.headers.etag)
      .expect(200);
  });

  it.each([
    ['unknown', 'b'.repeat(40)],
    ['not a hash', 'abc-def'],
    ['quote', "abc'"],
    ['too long', 'a'.repeat(300)],
    ['dot dot', '..'],
  ])('answers 404 for a hash that is %s', async (_, hash) => {
    const res = await http().get(`/snapshots/${encodeURIComponent(hash)}`);
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Snapshot not found');
  });

  it('switch off: creating gives 403, reading gives 404; back on: the same link works', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    await setPublish('false');
    try {
      await createSnapshot().expect(403);
      const res = await http().get(`/snapshots/${snapshot.hash}`).expect(404);
      expect(res.body.message).toBe('Snapshot not found');
      expect(await content(snapshot.id)).not.toBeNull();
    } finally {
      await setPublish('true');
    }
    await http().get(`/snapshots/${snapshot.hash}`).expect(200);
  });

  it('a taken-down snapshot answers 404, an unlisted one is still served', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const repo = db.getRepository(Snapshot);
    await repo.update(snapshot.id, {
      moderation: SnapshotModeration.TAKEN_DOWN,
    });
    await http().get(`/snapshots/${snapshot.hash}`).expect(404);
    await repo.update(snapshot.id, { moderation: SnapshotModeration.UNLISTED });
    await http().get(`/snapshots/${snapshot.hash}`).expect(200);
  });

  it('refuses a snapshot over the size limit with a clear message', async () => {
    const before = await db.getRepository(Snapshot).count();
    process.env.SNAPSHOT_MAX_SIZE_MB = '0.00001';
    try {
      const res = await createSnapshot('Too big').expect(413);
      expect(res.body.message).toMatch(/too large to publish.*limit/);
    } finally {
      delete process.env.SNAPSHOT_MAX_SIZE_MB;
    }
    expect(await db.getRepository(Snapshot).count()).toBe(before);
    expect(await db.getRepository(SnapshotContent).count()).toBe(before);
  });

  it('the projects list does not return snapshot content', async () => {
    await createSnapshot().expect(201);
    const res = await as(
      'owner',
      http().get(`/link-group-project/${ownerGroupId}`),
    ).expect(200);
    const snapshots = res.body.flatMap((link: any) => link.project.snapshots);
    expect(snapshots.length).toBeGreaterThan(0);
    for (const snapshot of snapshots) {
      expect(snapshot).not.toHaveProperty('workspace');
      expect(snapshot).not.toHaveProperty('content');
      expect(snapshot).not.toHaveProperty('thumbnail');
    }
    expect(res.text).not.toContain('generated_at');
  });

  it('deleting a snapshot removes its content row', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    expect(await content(snapshot.id)).not.toBeNull();
    await as(
      'other',
      http().delete(
        `/link-group-project/snapshot/delete/${snapshot.id}/${projectId}`,
      ),
    ).expect(403);
    await as(
      'owner',
      http().delete(
        `/link-group-project/snapshot/delete/${snapshot.id}/${projectId}`,
      ),
    ).expect(200);
    expect(await content(snapshot.id)).toBeNull();
    await http().get(`/snapshots/${snapshot.hash}`).expect(404);
  });

  describe('snapshots published as files before the move', () => {
    const legacyHash = 'c'.repeat(40);
    const legacyText = `${JSON.stringify(
      { generated_at: 1, workspace: { windows: {} } },
      null,
      2,
    )}\n`;
    let legacyId: number;
    const legacyFile = () =>
      path.join(UPLOAD_FOLDER, legacyHash, 'workspace.json');
    const move = async (...args: string[]) => {
      const lines: string[] = [];
      const report = await processAll(
        databaseStore(db, async () => undefined),
        {
          apply: args.includes('--apply'),
          mode: args.includes('--delete-files') ? 'delete-files' : 'move',
          only: [legacyId],
          uploadDir: UPLOAD_FOLDER,
          verbose: false,
        },
        (line) => lines.push(line),
      );
      return { report, lines };
    };

    beforeAll(async () => {
      const saved = await db.getRepository(Snapshot).save({
        title: 'Old',
        hash: legacyHash,
        creator: 'owner',
        project: { id: projectId },
      });
      legacyId = saved.id;
      fs.mkdirSync(path.dirname(legacyFile()), { recursive: true });
      fs.writeFileSync(legacyFile(), legacyText);
    });

    it('a snapshot not yet moved is served from its old file', async () => {
      expect(await content(legacyId)).toBeNull();
      const res = await http().get(`/snapshots/${legacyHash}`).expect(200);
      expect(res.text).toBe(legacyText);
    });

    it('the dry run changes nothing', async () => {
      const { report, lines } = await move();
      expect(report.changed).toBe(1);
      expect(lines.join('\n')).toMatch(/would copy/);
      expect(await content(legacyId)).toBeNull();
    });

    it('copies the file as is, and a second run changes nothing', async () => {
      const first = await move('--apply');
      expect(first.report.changed).toBe(1);
      expect((await content(legacyId))!.workspace).toBe(legacyText);
      expect(fs.existsSync(legacyFile())).toBe(true);

      const second = await move('--apply');
      expect(second.report.changed).toBe(0);
      expect(second.report.unchanged).toBe(1);

      const res = await http().get(`/snapshots/${legacyHash}`).expect(200);
      expect(res.text).toBe(legacyText);
    });

    it('the later step deletes the old folder; the link still works', async () => {
      const { report } = await move('--delete-files', '--apply');
      expect(report.changed).toBe(1);
      expect(fs.existsSync(path.dirname(legacyFile()))).toBe(false);
      const res = await http().get(`/snapshots/${legacyHash}`).expect(200);
      expect(res.text).toBe(legacyText);
    });
  });

  describe('GET /snapshots/:hash/thumbnail', () => {
    const image = Buffer.from('RIFF\0\0\0\0WEBPVP8 fake');
    let hash: string;
    let id: number;

    beforeAll(async () => {
      const { body } = await createSnapshot('Listed').expect(201);
      hash = body.hash;
      id = body.id;
      await db.getRepository(Snapshot).update(id, { listed: true });
      await db
        .getRepository(SnapshotContent)
        .update({ snapshotId: id }, { thumbnail: image });
    });

    afterEach(async () => {
      await setSetting('EXPLORE_ENABLED', 'false');
      await setPublish('true');
      await db
        .getRepository(Snapshot)
        .update(id, { listed: true, moderation: SnapshotModeration.OK });
    });

    it('answers 404 while Explore is off (the default)', async () => {
      await http().get(`/snapshots/${hash}/thumbnail`).expect(404);
    });

    it('serves the WebP image of a listed snapshot, with 304 on the ETag', async () => {
      await setSetting('EXPLORE_ENABLED', 'true');
      const res = await http()
        .get(`/snapshots/${hash}/thumbnail`)
        .buffer(true)
        .parse((r, done) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-type']).toBe('image/webp');
      expect(res.headers['cache-control']).toBe('public, max-age=60');
      expect(Buffer.compare(res.body, image)).toBe(0);
      await http()
        .get(`/snapshots/${hash}/thumbnail`)
        .set('If-None-Match', res.headers.etag)
        .expect(304);
    });

    it.each([
      ['not listed', { listed: false }],
      ['unlisted by an admin', { moderation: SnapshotModeration.UNLISTED }],
      ['taken down', { moderation: SnapshotModeration.TAKEN_DOWN }],
    ])('answers 404 when the snapshot is %s', async (_, change) => {
      await setSetting('EXPLORE_ENABLED', 'true');
      await db.getRepository(Snapshot).update(id, change);
      await http().get(`/snapshots/${hash}/thumbnail`).expect(404);
    });

    it('answers 404 when publishing is off, even with Explore on', async () => {
      await setSetting('EXPLORE_ENABLED', 'true');
      await setPublish('false');
      await http().get(`/snapshots/${hash}/thumbnail`).expect(404);
    });

    it('answers 404 when there is no thumbnail', async () => {
      await setSetting('EXPLORE_ENABLED', 'true');
      const { body } = await createSnapshot('No image').expect(201);
      await db.getRepository(Snapshot).update(body.id, { listed: true });
      await http().get(`/snapshots/${body.hash}/thumbnail`).expect(404);
    });
  });

  // Last: it uses up this client's quota on the route.
  it('rate-limits GET /snapshots/:hash per client', async () => {
    const hash = 'd'.repeat(40);
    let limited = false;
    for (let i = 0; i < 130 && !limited; i += 1) {
      const res = await http().get(`/snapshots/${hash}`);
      limited = res.status === 429;
    }
    expect(limited).toBe(true);
  });
});
