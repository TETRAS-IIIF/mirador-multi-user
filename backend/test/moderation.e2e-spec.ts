import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { throttlerOptions } from '../src/config/throttle';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { Setting } from '../src/BaseEntities/setting/Entities/setting.entity';
import { Snapshot } from '../src/BaseEntities/snapshot/entities/snapshot.entity';
import { SnapshotContent } from '../src/BaseEntities/snapshot/entities/snapshot-content.entity';
import { SnapshotReport } from '../src/BaseEntities/snapshot/entities/snapshot-report.entity';
import { SnapshotModeration } from '../src/BaseEntities/snapshot/entities/snapshot-moderation.enum';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { AuthService } from '../src/auth/auth.service';
import { DatabaseService } from '../src/BaseEntities/database/database.service';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { ModerationController } from '../src/moderation/moderation.controller';
import { SnapshotReportController } from '../src/moderation/snapshot-report.controller';
import { ModerationService } from '../src/moderation/moderation.service';
import { SnapshotPublicService } from '../src/BaseEntities/snapshot/snapshot-public.service';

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
 * Visitor reports and admin moderation, against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- moderation
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, throttler, controllers, settings and SQL
 * are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('snapshot moderation (e2e, real DB)', () => {
  const SECRET = 'e2e-moderation-secret';

  let app: INestApplication;
  let db: DataSource;
  const tokens: Record<string, string> = {};
  const snapshots: Record<string, Snapshot> = {};
  // Each test reports from its own address: the report limit is per client.
  let nextIp = 1;
  const freshIp = () => `198.51.${nextIp++}.7`;

  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);
  const report = (hash: string, body: object, ip = freshIp()) =>
    http()
      .post(`/snapshots/${hash}/report`)
      .set('X-Forwarded-For', ip)
      .send(body);
  const setPublish = (value: string) =>
    db.getRepository(Setting).update({ key: 'ALLOW_PUBLISH' }, { value });
  const reports = () => db.getRepository(SnapshotReport);

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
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
          User,
          Setting,
          Snapshot,
          SnapshotContent,
          SnapshotReport,
        ]),
      ],
      controllers: [SnapshotReportController, ModerationController],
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
        ModerationService,
        SnapshotPublicService,
        SettingsService,
        PublishPolicyService,
        {
          provide: UsersService,
          useFactory: (ds: DataSource) => ({
            findOne: (id: number) => ds.getRepository(User).findOneBy({ id }),
          }),
          inject: [DataSource],
        },
        {
          provide: AuthService,
          useFactory: (ds: DataSource) => ({
            findProfile: async (id: number) => {
              const user = await ds.getRepository(User).findOneBy({ id });
              return { id: user?.id, _isAdmin: user?._isAdmin };
            },
          }),
          inject: [DataSource],
        },
        { provide: DatabaseService, useValue: {} },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    (app as NestExpressApplication).set('trust proxy', true);
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);

    const jwt = moduleRef.get(JwtService);
    for (const name of ['user', 'admin']) {
      const user = await db.getRepository(User).save({
        mail: `${name}@example.org`,
        name,
        password: 'x',
        isEmailConfirmed: true,
        _isAdmin: name === 'admin',
      });
      tokens[name] = await jwt.signAsync(
        { sub: user.id, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }
    const repo = db.getRepository(Snapshot);
    for (const [key, extra] of Object.entries({
      ok: { listed: true },
      unlisted: { moderation: SnapshotModeration.UNLISTED },
      down: { moderation: SnapshotModeration.TAKEN_DOWN },
      other: {},
    })) {
      snapshots[key] = await repo.save({
        title: `Snapshot ${key}`,
        hash: `hash${key}`,
        creator: 'someone',
        ...extra,
      });
    }
    await db.getRepository(SnapshotContent).save({
      snapshotId: snapshots.ok.id,
      workspace: '{}',
      size: 2,
    });
  }, 60000);

  afterAll(async () => {
    await app?.close();
  });

  describe('POST /snapshots/:hash/report (public)', () => {
    it('stores a report without login, with the network only', async () => {
      const res = await report(
        snapshots.ok.hash,
        { reason: 'copyright', message: '  My picture  ' },
        '203.0.113.45',
      ).expect(201);
      expect(res.body).toEqual({ message: 'Report received' });
      const stored = await reports().findOneByOrFail({
        snapshotId: snapshots.ok.id,
      });
      expect(stored).toMatchObject({
        reason: 'copyright',
        message: 'My picture',
        network: '203.0.113.0',
        resolvedAt: null,
      });
    });

    it('does not store the same open report twice', async () => {
      const before = await reports().count();
      await report(
        snapshots.ok.hash,
        { reason: 'copyright', message: 'My picture' },
        '203.0.113.46',
      ).expect(201);
      expect(await reports().count()).toBe(before);
    });

    it('accepts reports on an unlisted snapshot: its link still works', async () => {
      await report(snapshots.unlisted.hash, { reason: 'other' }).expect(201);
    });

    it.each([
      ['an unknown hash', 'nosuchhash'],
      ['a malformed hash', 'abc-def'],
      ['a too long hash', 'a'.repeat(200)],
    ])('answers 404 for %s', async (_label, hash) => {
      await report(hash, { reason: 'other' }).expect(404);
    });

    it('answers 404 for a taken-down snapshot', async () => {
      await report(snapshots.down.hash, { reason: 'other' }).expect(404);
    });

    it('answers 404 when publishing is off, and works again after', async () => {
      await setPublish('false');
      try {
        await report(snapshots.ok.hash, { reason: 'other' }).expect(404);
      } finally {
        await setPublish('true');
      }
      await report(snapshots.ok.hash, { reason: 'other' }).expect(201);
    });

    it.each([
      [{}],
      [{ reason: 'spam' }],
      [{ reason: ['other'] }],
      [{ reason: 'other', message: 42 }],
      [{ reason: 'other', message: 'x'.repeat(1001) }],
    ])('refuses the body %j', async (body) => {
      const before = await reports().count();
      await report(snapshots.ok.hash, body).expect(400);
      expect(await reports().count()).toBe(before);
    });

    it('drops fields a visitor cannot set', async () => {
      await report(
        snapshots.other.hash,
        { reason: 'other', resolvedAt: '2020-01-01', snapshotId: 1 },
        '192.0.2.200',
      ).expect(201);
      const stored = await reports().findOneByOrFail({
        snapshotId: snapshots.other.id,
      });
      expect(stored.resolvedAt).toBeNull();
    });

    it('is rate-limited per client address', async () => {
      const ip = '192.0.2.10';
      for (let i = 0; i < 5; i++) {
        await report(
          snapshots.ok.hash,
          { reason: 'other', message: `n${i}` },
          ip,
        ).expect(201);
      }
      await report(
        snapshots.ok.hash,
        { reason: 'other', message: 'one more' },
        ip,
      ).expect(429);
      // Another address is not affected.
      await report(snapshots.ok.hash, { reason: 'other' }, '192.0.2.99').expect(
        201,
      );
    });
  });

  describe('admin routes', () => {
    const routes = () =>
      [
        () => http().get('/moderation/snapshots'),
        () => http().get('/moderation/reports'),
        () =>
          http()
            .patch(`/moderation/snapshots/${snapshots.other.id}`)
            .send({ moderation: 'taken_down' }),
        () => http().post('/moderation/reports/1/resolve'),
      ] as (() => request.Test)[];

    it('answer 401 without a token and 403 for a non-admin', async () => {
      for (const route of routes()) {
        await route().expect(401);
        await as('user', route()).expect(403);
      }
      const other = await db
        .getRepository(Snapshot)
        .findOneByOrFail({ id: snapshots.other.id });
      expect(other.moderation).toBe(SnapshotModeration.OK);
    });

    it('lists snapshots with their open reports and size', async () => {
      const res = await as('admin', http().get('/moderation/snapshots')).expect(
        200,
      );
      expect(res.body.total).toBe(4);
      const ok = res.body.items.find(
        (s: { id: number }) => s.id === snapshots.ok.id,
      );
      expect(ok).toMatchObject({
        hash: snapshots.ok.hash,
        listed: true,
        moderation: 'ok',
        size: 2,
      });
      expect(ok.openReports).toBeGreaterThan(1);
      expect(ok).not.toHaveProperty('workspace');
    });

    it('filters snapshots', async () => {
      const get = (query: string) =>
        as('admin', http().get(`/moderation/snapshots?${query}`)).expect(200);
      const ids = (res: request.Response) =>
        res.body.items.map((s: { id: number }) => s.id).sort();

      expect(ids(await get('moderation=taken_down'))).toEqual([
        snapshots.down.id,
      ]);
      expect(ids(await get('listed=yes'))).toEqual([snapshots.ok.id]);
      expect(ids(await get('reported=true'))).toEqual(
        [snapshots.ok.id, snapshots.unlisted.id, snapshots.other.id].sort(),
      );
      expect(ids(await get('search=unlisted'))).toEqual([
        snapshots.unlisted.id,
      ]);
      // LIKE wildcards are matched literally.
      expect((await get('search=%25')).body.total).toBe(0);
      const paged = await get('pageSize=1&page=2');
      expect(paged.body).toMatchObject({ page: 2, pageSize: 1, total: 4 });
      expect(paged.body.items).toHaveLength(1);
    });

    it.each([
      'moderation=deleted',
      'page=0',
      'pageSize=1000',
      'listed=yes&listed=no',
      'reported=1',
    ])('refuses the query %s', async (query) => {
      await as('admin', http().get(`/moderation/snapshots?${query}`)).expect(
        400,
      );
    });

    it('lists open reports with their snapshot, then resolves one', async () => {
      const open = await as('admin', http().get('/moderation/reports')).expect(
        200,
      );
      expect(open.body.total).toBeGreaterThan(0);
      const first = open.body.items[0];
      expect(first.snapshot).toEqual(
        expect.objectContaining({
          id: expect.any(Number),
          hash: expect.any(String),
        }),
      );
      expect(first.resolvedAt).toBeNull();

      await as(
        'admin',
        http().post(`/moderation/reports/${first.id}/resolve`),
      ).expect(200, { resolved: 1 });
      // Again: nothing more to do.
      await as(
        'admin',
        http().post(`/moderation/reports/${first.id}/resolve`),
      ).expect(200, { resolved: 0 });

      const resolved = await as(
        'admin',
        http().get('/moderation/reports?status=resolved'),
      ).expect(200);
      expect(resolved.body.items.map((r: { id: number }) => r.id)).toContain(
        first.id,
      );
      const byId = await as(
        'admin',
        http().get(
          `/moderation/reports?status=all&snapshotId=${first.snapshot.id}`,
        ),
      ).expect(200);
      expect(
        byId.body.items.every(
          (r: { snapshot: { id: number } }) =>
            r.snapshot.id === first.snapshot.id,
        ),
      ).toBe(true);
    });

    it('answers 404 for an unknown report or snapshot, 400 for a bad id', async () => {
      await as(
        'admin',
        http().post('/moderation/reports/999999/resolve'),
      ).expect(404);
      await as(
        'admin',
        http().patch('/moderation/snapshots/999999').send({ moderation: 'ok' }),
      ).expect(404);
      await as(
        'admin',
        http().patch('/moderation/snapshots/abc').send({ moderation: 'ok' }),
      ).expect(400);
      await as(
        'admin',
        http()
          .patch(`/moderation/snapshots/${snapshots.other.id}`)
          .send({ moderation: 'gone' }),
      ).expect(400);
    });

    it('takes a snapshot down, closing its reports: reports then answer 404', async () => {
      await report(snapshots.other.hash, { reason: 'inappropriate' }).expect(
        201,
      );
      await as(
        'admin',
        http()
          .patch(`/moderation/snapshots/${snapshots.other.id}`)
          .send({ moderation: 'taken_down', resolveReports: true }),
      ).expect(200, { id: snapshots.other.id, moderation: 'taken_down' });
      expect(
        await reports().count({
          where: { snapshotId: snapshots.other.id, resolvedAt: IsNull() },
        }),
      ).toBe(0);
      await report(snapshots.other.hash, { reason: 'other' }).expect(404);

      // Back to ok: the link (and reporting) works again.
      await as(
        'admin',
        http()
          .patch(`/moderation/snapshots/${snapshots.other.id}`)
          .send({ moderation: 'ok' }),
      ).expect(200);
      await report(snapshots.other.hash, { reason: 'other' }).expect(201);
    });

    it('unlists a snapshot without closing its reports', async () => {
      const open = () =>
        reports().countBy({
          snapshotId: snapshots.ok.id,
          resolvedAt: IsNull(),
        });
      const before = await open();
      await as(
        'admin',
        http()
          .patch(`/moderation/snapshots/${snapshots.ok.id}`)
          .send({ moderation: 'unlisted' }),
      ).expect(200);
      expect(await open()).toBe(before);
      await report(snapshots.ok.hash, { reason: 'other' }).expect(201);
    });
  });
});
