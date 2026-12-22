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
import { SnapshotContent } from '../src/BaseEntities/snapshot/entities/snapshot-content.entity';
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

jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-publish-'));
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
 * The ALLOW_PUBLISH switch, against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- publish-switch
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, controllers, settings, snapshot services
 * and SQL are real; only services these routes do not use are stubbed.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('publish switch (e2e, real DB)', () => {
  const SECRET = 'e2e-publish-secret';

  let app: INestApplication;
  let db: DataSource;
  let tokens: Record<string, string>;
  const users: Record<string, User> = {};
  let projectId: number;

  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);

  const setPublish = (value: string) =>
    db.getRepository(Setting).update({ key: 'ALLOW_PUBLISH' }, { value });

  const createSnapshot = (title = 'Snap') =>
    as(
      'owner',
      http().post('/link-group-project/snapshot/').send({ title, projectId }),
    );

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
          LinkGroupProject,
          LinkUserGroup,
          User,
          UserGroup,
          Project,
          Snapshot,
          Setting,
          Metadata,
          Annotation,
          AnnotationBatch,
          AnnotationPage,
          AnnotationRejection,
        ]),
      ],
      controllers: [LinkGroupProjectController, SettingsController],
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
    for (const name of ['owner', 'admin']) {
      const user = await db.getRepository(User).save({
        mail: `${name}@example.org`,
        name,
        password: 'x',
        isEmailConfirmed: true,
        _isAdmin: name === 'admin',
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
      userWorkspace: { windows: {} },
      metadata: {},
    } as any);
    projectId = project.id;
  }, 60000);

  afterAll(async () => {
    await app?.close();
    fs.rmSync(path.dirname(UPLOAD_FOLDER), { recursive: true, force: true });
  });

  it('starts with publishing on and Explore off, readable without login', async () => {
    const res = await http().get('/settings').expect(200);
    const values = Object.fromEntries(
      res.body.mutableSettings.map(({ key, value }) => [key, value]),
    );
    expect(values.ALLOW_PUBLISH).toBe('true');
    expect(values.EXPLORE_ENABLED).toBe('false');
  });

  it('lets an admin, and only an admin, change the switch', async () => {
    await as(
      'owner',
      http().post('/settings').send({ key: 'ALLOW_PUBLISH', value: 'false' }),
    ).expect(403);
    await http()
      .post('/settings')
      .send({ key: 'ALLOW_PUBLISH', value: 'false' })
      .expect(401);
    await as(
      'owner',
      http().post('/settings').send({ key: 'EXPLORE_ENABLED', value: 'true' }),
    ).expect(403);
    const unchanged = await db
      .getRepository(Setting)
      .findOneBy({ key: 'ALLOW_PUBLISH' });
    expect(unchanged?.value).toBe('true');

    await as(
      'admin',
      http().post('/settings').send({ key: 'ALLOW_PUBLISH', value: 'false' }),
    ).expect(201);
    const changed = await http().get('/settings').expect(200);
    expect(
      changed.body.mutableSettings.find(
        ({ key }: { key: string }) => key === 'ALLOW_PUBLISH',
      ).value,
    ).toBe('false');
    await setPublish('true');
  });

  it('switch on: creates a snapshot and its content', async () => {
    const res = await createSnapshot().expect(201);
    expect(res.body.hash).toMatch(/^[A-Za-z0-9]+$/);
    expect(
      await db
        .getRepository(SnapshotContent)
        .findOneBy({ snapshotId: res.body.id }),
    ).not.toBeNull();
  });

  it('switch off: create and update answer 403, delete still works', async () => {
    const { body: snapshot } = await createSnapshot('Before').expect(201);
    await setPublish('false');
    try {
      const before = await db.getRepository(Snapshot).count();
      const refused = await createSnapshot('Refused').expect(403);
      expect(refused.body.message).toBe(
        'Publishing is disabled on this instance',
      );
      expect(await db.getRepository(Snapshot).count()).toBe(before);

      await as(
        'owner',
        http().post('/link-group-project/snapshot/update').send({
          title: 'Renamed',
          snapshotId: snapshot.id,
          projectId,
        }),
      ).expect(403);
      const kept = await db
        .getRepository(Snapshot)
        .findOneBy({ id: snapshot.id });
      expect(kept?.title).toBe('Before');

      await as(
        'owner',
        http().delete(
          `/link-group-project/snapshot/delete/${snapshot.id}/${projectId}`,
        ),
      ).expect(200);
      expect(
        await db.getRepository(Snapshot).findOneBy({ id: snapshot.id }),
      ).toBeNull();
      expect(fs.existsSync(path.join(UPLOAD_FOLDER, snapshot.hash))).toBe(
        false,
      );
    } finally {
      await setPublish('true');
    }
  });

  it('any value other than "true" turns publishing off', async () => {
    await setPublish('yes');
    try {
      await createSnapshot().expect(403);
    } finally {
      await setPublish('true');
    }
  });

  it('switch back on: update works again', async () => {
    const { body: snapshot } = await createSnapshot('Again').expect(201);
    await as(
      'owner',
      http().post('/link-group-project/snapshot/update').send({
        title: 'Renamed',
        snapshotId: snapshot.id,
        projectId,
      }),
    ).expect(201);
  });

  it('refuses a user without rights on the project before the switch', async () => {
    await as(
      'admin',
      http()
        .post('/link-group-project/snapshot/')
        .send({ title: 'x', projectId }),
    ).expect(403);
  });
});
