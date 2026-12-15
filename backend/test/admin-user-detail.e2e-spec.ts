import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { UserManagementController } from '../src/user-management/user-management.controller';
import { UserManagementService } from '../src/user-management/user-management.service';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { EmailServerService } from '../src/utils/email/email.service';
import { AuthService } from '../src/auth/auth.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { TokenVersionModule } from '../src/token-version/token-version.module';
import { mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';

/**
 * Admin user detail page and its actions (`/user-management/users/:id/...`)
 * against a real MariaDB, with the real token check, so a suspension ends
 * open sessions:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- admin-user-detail
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Mail sending is mocked.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('admin user detail (e2e, real DB)', () => {
  const SECRET = 'e2e-admin-user-detail-secret';

  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;
  const ids: Record<string, number> = {};
  const auth = { sendResetLinkIfAccountExists: jest.fn() };
  const email = { sendConfirmationEmail: jest.fn() };

  const http = () => request(app.getHttpServer());
  /** A login token as AuthService issues it, with the current version. */
  const tokenFor = async (id: number) => {
    const user = await db.getRepository(User).findOneBy({ id });
    return jwt.sign(
      { sub: id, isEmailConfirmed: true, tv: user.tokenVersion },
      { secret: SECRET },
    );
  };
  /** Sends `req` as user `id` and checks the status. */
  const as = async (id: number, req: request.Test, status: number) =>
    req.set('Authorization', `Bearer ${await tokenFor(id)}`).expect(status);
  const users = () => db.getRepository(User);

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    // A suspension must be seen at once, not after the cache lifetime.
    process.env.TOKEN_VERSION_CACHE_SECONDS = '0';
    const moduleRef = await Test.createTestingModule({
      imports: [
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
        TypeOrmModule.forFeature([User]),
        TokenVersionModule,
      ],
      controllers: [UserManagementController],
      providers: [
        UsersService,
        { provide: UserManagementService, useValue: {} },
        { provide: EmailServerService, useValue: email },
        { provide: AuthService, useValue: auth },
        {
          provide: SettingsService,
          useValue: {
            isAdmin: async (id: number) =>
              (await users().findOneBy({ id }))?._isAdmin,
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);
    jwt = moduleRef.get(JwtService);

    for (const [name, extra] of [
      ['admin', { _isAdmin: true }],
      ['alice', {}],
      ['newcomer', { isEmailConfirmed: false, termsValidatedAt: null }],
    ] as [string, Partial<User>][]) {
      const user = await users().save({
        mail: `${name}@example.org`,
        name,
        password: 'hash-not-used',
        isEmailConfirmed: true,
        termsValidatedAt: new Date(),
        preferredLanguage: 'fr' as never,
        ...extra,
      });
      ids[name] = user.id;
    }
    for (let i = 1; i <= 12; i++) {
      await db.getRepository(Project).insert({
        title: `project ${i}`,
        ownerId: ids.alice,
        created_at: new Date(Date.UTC(2026, 0, i)),
      });
    }
    const media = await db.getRepository(Media).save(
      ['kept', 'deleted'].map((title) => ({
        title,
        description: '',
        idCreator: ids.alice,
        origin: mediaOrigin.LINK,
        mediaTypes: mediaTypes.IMAGE,
      })),
    );
    await db.getRepository(Media).softDelete(media[1].id);
  });

  afterAll(async () => {
    delete process.env.TOKEN_VERSION_CACHE_SECONDS;
    await app?.close();
  });

  it('shows a user with counts and their latest items, deleted media left out', async () => {
    const res = await as(
      ids.admin,
      http().get(`/user-management/users/${ids.alice}`),
      200,
    );
    expect(res.body.user).toMatchObject({
      id: ids.alice,
      mail: 'alice@example.org',
      projectCount: 12,
      manifestCount: 0,
      mediaCount: 1,
      suspendedAt: null,
    });
    expect(res.body.user.password).toBeUndefined();
    expect(res.body.latestProjects).toHaveLength(10);
    expect(res.body.latestProjects[0].title).toBe('project 12');
    expect(res.body.latestMedia.map((m) => m.title)).toEqual(['kept']);
  });

  it('answers 404 for an unknown user, 400 for a bad id, 403 to a non-admin', async () => {
    await as(ids.admin, http().get('/user-management/users/999999'), 404);
    await as(ids.admin, http().get('/user-management/users/abc'), 400);
    await as(
      ids.alice,
      http().get(`/user-management/users/${ids.newcomer}`),
      403,
    );
    await http().get(`/user-management/users/${ids.alice}`).expect(401);
  });

  it('suspension ends open sessions, and reactivation allows new ones', async () => {
    const aliceToken = await tokenFor(ids.alice);
    const asAlice = (token: string) =>
      http()
        .get(`/user-management/users/${ids.alice}`)
        .set('Authorization', `Bearer ${token}`);
    // Accepted token, but not an admin.
    await asAlice(aliceToken).expect(403);

    await as(
      ids.admin,
      http().post(`/user-management/users/${ids.alice}/suspend`),
      204,
    );
    expect((await users().findOneBy({ id: ids.alice })).suspendedAt).toEqual(
      expect.any(Date),
    );
    await asAlice(aliceToken).expect(401);
    // Even a token with the new version is refused while suspended.
    await asAlice(await tokenFor(ids.alice)).expect(401);

    const listed = await as(
      ids.admin,
      http().get('/user-management/users?filter=suspended'),
      200,
    );
    expect(listed.body.items.map((u) => u.name)).toEqual(['alice']);

    await as(
      ids.admin,
      http().post(`/user-management/users/${ids.alice}/reactivate`),
      204,
    );
    expect((await users().findOneBy({ id: ids.alice })).suspendedAt).toBeNull();
    await asAlice(aliceToken).expect(401);
    await asAlice(await tokenFor(ids.alice)).expect(403);
  });

  it('refuses to suspend an admin (409) and lets only admins suspend', async () => {
    await as(
      ids.admin,
      http().post(`/user-management/users/${ids.admin}/suspend`),
      409,
    );
    await as(
      ids.alice,
      http().post(`/user-management/users/${ids.newcomer}/suspend`),
      403,
    );
    expect(
      (await users().findOneBy({ id: ids.newcomer })).suspendedAt,
    ).toBeNull();
  });

  it('resends the confirmation mail only to an account still to confirm', async () => {
    await as(
      ids.admin,
      http().post(`/user-management/users/${ids.newcomer}/resend-confirmation`),
      204,
    );
    expect(email.sendConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'newcomer@example.org', language: 'fr' }),
    );
    await as(
      ids.admin,
      http().post(`/user-management/users/${ids.alice}/resend-confirmation`),
      409,
    );
  });

  it('sends a password reset link to the user', async () => {
    await as(
      ids.admin,
      http().post(`/user-management/users/${ids.alice}/password-reset`),
      204,
    );
    expect(auth.sendResetLinkIfAccountExists).toHaveBeenCalledWith(
      'alice@example.org',
    );
  });
});
