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

jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-republish-'));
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
 * "Update from project": POST /link-group-project/snapshot/republish replaces
 * a snapshot's content and keeps its link (root_repo_claude#37), against a
 * real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- snapshot-republish
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, throttling, controllers, settings,
 * snapshot services and SQL are real; only services these routes do not use
 * are stubbed.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('snapshot update from project (e2e, real DB)', () => {
  const SECRET = 'e2e-republish-secret';
  const ROUTE = '/link-group-project/snapshot/republish';

  let app: INestApplication;
  let db: DataSource;
  let tokens: Record<string, string>;
  const users: Record<string, User> = {};
  let projectId: number;

  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);

  const setSetting = (key: string, value: string) =>
    db.getRepository(Setting).update({ key }, { value });
  const setPublish = (value: string) => setSetting('ALLOW_PUBLISH', value);

  const createSnapshot = (title = 'Snap', project = projectId) =>
    as(
      'owner',
      http()
        .post('/link-group-project/snapshot/')
        .send({ title, projectId: project }),
    );
  const republish = (
    snapshotId: unknown,
    project: unknown = projectId,
    who = 'owner',
  ) => as(who, http().post(ROUTE).send({ snapshotId, projectId: project }));
  const content = (snapshotId: number) =>
    db.getRepository(SnapshotContent).findOneBy({ snapshotId });
  const setCatalog = (manifestId: string, project = projectId) =>
    db.getRepository(Project).update(project, {
      userWorkspace: { windows: {}, catalog: [{ manifestId }] },
    });
  const catalogOf = (text: string) => JSON.parse(text).workspace.catalog;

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

  beforeEach(() => setCatalog('https://x/m'));

  it('refuses a request without token (401)', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    await http()
      .post(ROUTE)
      .send({ snapshotId: snapshot.id, projectId })
      .expect(401);
  });

  it('refuses a user without rights on the project (403)', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const before = await content(snapshot.id);
    await setCatalog('https://x/changed');
    await republish(snapshot.id, projectId, 'other').expect(403);
    expect((await content(snapshot.id))!.workspace).toBe(before!.workspace);
  });

  it("answers 404 for a snapshot of another user's project, sent with one's own project", async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const { project: otherProject } = await app
      .get(LinkGroupProjectService)
      .createProject({
        title: 'Other',
        ownerId: users.other.id,
        userWorkspace: { windows: {} },
        metadata: {},
      } as any);
    const res = await republish(snapshot.id, otherProject.id, 'other').expect(
      404,
    );
    expect(res.body.message).not.toMatch(/https:/);
    await republish(999999, projectId).expect(404);
  });

  it.each([
    ['a string id', 'abc'],
    ['an array', [1]],
    ['zero', 0],
    ['a decimal', 1.5],
    ['nothing', undefined],
  ])('answers 400 for a snapshotId that is %s', async (_, value) => {
    await republish(value).expect(400);
  });

  it('owner: keeps the link, card and thumbnail, serves the new content with a new ETag', async () => {
    const { body: created } = await createSnapshot('Kept title').expect(201);
    const card = {
      description: 'A card',
      tags: ['a', 'b'],
      listed: true,
      moderation: SnapshotModeration.UNLISTED,
    };
    await db.getRepository(Snapshot).update(created.id, card);
    const thumbnail = Buffer.from('RIFF....WEBP');
    await db
      .getRepository(SnapshotContent)
      .update({ snapshotId: created.id }, { thumbnail });
    const before = await db.getRepository(Snapshot).findOneBy({
      id: created.id,
    });

    const first = await http().get(`/snapshots/${created.hash}`).expect(200);
    expect(catalogOf(first.text)).toEqual([{ manifestId: 'https://x/m' }]);

    await setCatalog('https://x/changed');
    const { body } = await republish(created.id).expect(200);

    expect(body).toMatchObject({
      id: created.id,
      hash: created.hash,
      title: 'Kept title',
      ...card,
    });
    expect(body).not.toHaveProperty('workspace');
    expect(body).not.toHaveProperty('thumbnail');
    expect(new Date(body.updated_at).getTime()).toBeGreaterThan(
      before!.updated_at.getTime(),
    );

    const stored = await content(created.id);
    expect(stored!.thumbnail).toEqual(thumbnail);
    expect(stored!.size).toBe(Buffer.byteLength(stored!.workspace, 'utf8'));
    expect(catalogOf(stored!.workspace)).toEqual([
      { manifestId: 'https://x/changed' },
    ]);
    expect(
      await db.getRepository(Snapshot).count({ where: { hash: created.hash } }),
    ).toBe(1);

    const second = await http()
      .get(`/snapshots/${created.hash}`)
      .set('If-None-Match', first.headers.etag)
      .expect(200);
    expect(second.headers.etag).not.toBe(first.headers.etag);
    expect(second.text).toBe(stored!.workspace);
    await http()
      .get(`/snapshots/${created.hash}`)
      .set('If-None-Match', second.headers.etag)
      .expect(304);
  });

  it('publishing off: 403 and the content stays', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const before = await content(snapshot.id);
    await setCatalog('https://x/changed');
    await setPublish('false');
    try {
      const res = await republish(snapshot.id).expect(403);
      expect(res.body.message).toBe('Publishing is disabled on this instance');
    } finally {
      await setPublish('true');
    }
    expect((await content(snapshot.id))!.workspace).toBe(before!.workspace);
  });

  it('taken down: 409 and the content stays', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const before = await content(snapshot.id);
    await db
      .getRepository(Snapshot)
      .update(snapshot.id, { moderation: SnapshotModeration.TAKEN_DOWN });
    await setCatalog('https://x/changed');
    const res = await republish(snapshot.id).expect(409);
    expect(res.body.message).toMatch(/taken down/);
    expect((await content(snapshot.id))!.workspace).toBe(before!.workspace);
    const row = await db.getRepository(Snapshot).findOneBy({ id: snapshot.id });
    expect(row!.moderation).toBe(SnapshotModeration.TAKEN_DOWN);
  });

  it('too large: 413 and the content stays', async () => {
    const { body: snapshot } = await createSnapshot().expect(201);
    const before = await content(snapshot.id);
    await setCatalog('https://x/changed');
    process.env.SNAPSHOT_MAX_SIZE_MB = '0.00001';
    try {
      const res = await republish(snapshot.id).expect(413);
      expect(res.body.message).toMatch(/too large to publish/);
    } finally {
      delete process.env.SNAPSHOT_MAX_SIZE_MB;
    }
    expect((await content(snapshot.id))!.workspace).toBe(before!.workspace);
  });

  it('a project without workspace: 400', async () => {
    const { project } = await app.get(LinkGroupProjectService).createProject({
      title: 'Emptied',
      ownerId: users.owner.id,
      userWorkspace: { windows: {} },
      metadata: {},
    } as any);
    const { body: snapshot } = await createSnapshot('x', project.id).expect(
      201,
    );
    await db.getRepository(Project).update(project.id, { userWorkspace: null });
    await republish(snapshot.id, project.id).expect(400);
  });

  it('a snapshot published as a file gets a content row; its old folder is removed', async () => {
    const hash = 'd'.repeat(40);
    const file = path.join(UPLOAD_FOLDER, hash, 'workspace.json');
    const oldText = JSON.stringify({ generated_at: 1, workspace: {} });
    const saved = await db.getRepository(Snapshot).save({
      title: 'Old',
      hash,
      creator: 'owner',
      project: { id: projectId },
    });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, oldText);
    expect(await content(saved.id)).toBeNull();

    await setCatalog('https://x/changed');
    const { body } = await republish(saved.id).expect(200);
    expect(body.hash).toBe(hash);

    const stored = await content(saved.id);
    expect(stored).not.toBeNull();
    expect(stored!.thumbnail).toBeNull();
    expect(catalogOf(stored!.workspace)).toEqual([
      { manifestId: 'https://x/changed' },
    ]);
    const res = await http().get(`/snapshots/${hash}`).expect(200);
    expect(res.text).toBe(stored!.workspace);
    expect(fs.existsSync(path.dirname(file))).toBe(false);
  });
});
