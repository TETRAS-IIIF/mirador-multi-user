import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { ImpersonationController } from '../src/impersonation/impersonation.controller';
import { ImpersonationService } from '../src/impersonation/impersonation.service';
import { Impersonation } from '../src/impersonation/entities/impersonation.entity';
import { UsersController } from '../src/BaseEntities/users/users.controller';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { SubscriptionCheckService } from '../src/subscription-check/subscription-check.service';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Admin impersonation against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- impersonation
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Mail and settings are mocked; controllers, guards,
 * services, JWT and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;
const SECRET = 'e2e-impersonation-secret';

describeDb('impersonation (e2e, real DB)', () => {
  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;
  let settings: Record<string, string | undefined>;
  let admin: User;
  let alice: User;
  let bob: User;
  const previousEnv = { ...process.env };

  const http = () => request(app.getHttpServer());
  const users = () => db.getRepository(User);
  const impersonations = () => db.getRepository(Impersonation);
  const saveUser = async (mail: string, extra: Partial<User> = {}) =>
    users().save({
      mail,
      name: mail.split('@')[0],
      password: await bcrypt.hash(`${mail}-password`, 4),
      isEmailConfirmed: true,
      ...extra,
    });
  const tokenFor = (user: User) =>
    jwt.sign({ sub: user.id, user: user.name, isEmailConfirmed: true });
  const initiate = (bearer: string | undefined, targetUserId: unknown) => {
    const req = http().post('/auth/impersonate/initiate');
    if (bearer) req.set('Authorization', `Bearer ${bearer}`);
    return req.send({ targetUserId });
  };
  const callback = (token: string, userId: number) =>
    http().post('/auth/impersonate/callback').query({ token, userId });
  /** Starts an impersonation with OIDC on and returns its one-time token. */
  const oneTimeToken = async (target: User) => {
    settings[SettingKeys.OPENID_CONNECTION] = 'true';
    const res = await initiate(tokenFor(admin), target.id).expect(200);
    const redirect = new URL(
      new URL(res.body.oidcLogoutUrl).searchParams.get(
        'post_logout_redirect_uri',
      ),
    );
    expect(redirect.searchParams.get('userId')).toBe(String(target.id));
    return redirect.searchParams.get('token');
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    process.env.FRONTEND_URL = 'https://mmu.example.org';
    process.env.OIDC_ISSUER = 'https://idp.example.org/realms/mmu';
    process.env.OIDC_CLIENT_ID = 'mmu';
    delete process.env.SMTP_DOMAIN;

    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
        JwtModule.register({ global: true, secret: SECRET }),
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
          UserGroup,
          LinkUserGroup,
          Impersonation,
        ]),
      ],
      controllers: [AuthController, ImpersonationController, UsersController],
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
        AuthService,
        SubscriptionCheckService,
        ImpersonationService,
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        {
          provide: EmailServerService,
          useValue: {
            sendMail: jest.fn(),
            sendConfirmationEmail: jest.fn(),
            sendInternalServerErrorNotification: jest.fn(),
          },
        },
        {
          provide: LinkMetadataFormatGroupService,
          useValue: { createMetadataFormat: jest.fn() },
        },
        {
          provide: SettingsService,
          useValue: { get: async (key: string) => settings[key] ?? null },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();
    db = moduleRef.get(DataSource);
    jwt = moduleRef.get(JwtService);

    admin = await saveUser('root@example.org', { _isAdmin: true });
    alice = await saveUser('alice@example.org');
    bob = await saveUser('bob@example.org');
  });

  afterAll(async () => {
    process.env = previousEnv;
    await app?.close();
  });

  beforeEach(() => {
    settings = {
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
      [SettingKeys.OPENID_CONNECTION]: 'false',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
  });

  describe('starting an impersonation', () => {
    it('gives the admin a token of the user carrying impersonatedBy (OIDC off)', async () => {
      const res = await initiate(tokenFor(admin), alice.id).expect(200);

      const claims = jwt.verify(res.body.access_token);
      expect(claims.sub).toBe(alice.id);
      expect(claims.impersonatedBy).toBe(admin.id);
      // No subscription claims: the subscription check exempts such tokens
      // (an admin acts for the user), see subscription-check.e2e-spec.ts.
      expect(claims).not.toHaveProperty('subscriptionCheck');

      const profile = await http()
        .get('/auth/profile')
        .set('Authorization', `Bearer ${res.body.access_token}`)
        .expect(200);
      expect(profile.body.mail).toBe('alice@example.org');

      const rows = await impersonations().find({
        relations: { user: true, adminUser: true },
      });
      const row = rows.find((r) => r.user.id === alice.id);
      expect(row.adminUser.id).toBe(admin.id);
      expect(row.used).toBe(true);
    });

    it('exchanges the one-time token once after the OIDC logout (OIDC on)', async () => {
      const token = await oneTimeToken(alice);

      const res = await callback(token, alice.id).expect(200);
      const claims = jwt.verify(res.body.access_token);
      expect(claims.sub).toBe(alice.id);
      expect(claims.impersonatedBy).toBe(admin.id);
    });

    it('answers 401 without a session', async () => {
      await initiate(undefined, alice.id).expect(401);
    });

    it('answers 403 to a user who is not an admin', async () => {
      await initiate(tokenFor(bob), alice.id).expect(403);
    });

    it('answers 404 for an unknown user and 400 without a target', async () => {
      await initiate(tokenFor(admin), 999999).expect(404);
      await initiate(tokenFor(admin), undefined).expect(400);
    });

    it('refuses to start another impersonation from an impersonated session', async () => {
      const { body } = await initiate(tokenFor(admin), alice.id).expect(200);
      await initiate(body.access_token, bob.id).expect(403);
    });
  });

  describe('one-time token', () => {
    it('refuses a second use of the callback', async () => {
      const token = await oneTimeToken(alice);
      await callback(token, alice.id).expect(200);
      await callback(token, alice.id).expect(401);
    });

    it('lets only one of two parallel uses succeed', async () => {
      const token = await oneTimeToken(alice);
      const results = await Promise.all([
        callback(token, alice.id),
        callback(token, alice.id),
        http().post('/auth/login').send({
          mail: '',
          password: '',
          isImpersonate: token,
        }),
      ]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 401, 401]);
    });

    it('is single-use through POST /auth/login too', async () => {
      const token = await oneTimeToken(alice);
      const login = () =>
        http()
          .post('/auth/login')
          .send({ mail: '', password: '', isImpersonate: token });

      const res = await login().expect(200);
      expect(jwt.verify(res.body.access_token).impersonatedBy).toBe(admin.id);
      await login().expect(401);
      await callback(token, alice.id).expect(401);
    });

    it('refuses an expired token', async () => {
      const token = await oneTimeToken(alice);
      await impersonations().update(
        { token },
        { exchangeBefore: new Date(Date.now() - 1000) },
      );
      await callback(token, alice.id).expect(401);
    });

    it('answers 401 for an unknown token and 400 without one', async () => {
      await callback('not-a-token', alice.id).expect(401);
      await http().post('/auth/impersonate/callback').expect(400);
    });
  });

  describe('PATCH /users/update', () => {
    it('refuses to change the password or mail while impersonating', async () => {
      const before = await users().findOneBy({ id: alice.id });
      const { body } = await initiate(tokenFor(admin), alice.id).expect(200);

      await http()
        .patch('/users/update')
        .set('Authorization', `Bearer ${body.access_token}`)
        .send({
          mail: 'attacker@example.org',
          oldPassword: 'alice@example.org-password',
          newPassword: 'new-password-123',
          confirmPassword: 'new-password-123',
        })
        .expect(403);

      const after = await users().findOneBy({ id: alice.id });
      expect(after.mail).toBe(before.mail);
      expect(after.password).toBe(before.password);
    });

    it('still lets users update their own profile', async () => {
      await http()
        .patch('/users/update')
        .set('Authorization', `Bearer ${tokenFor(bob)}`)
        .send({ name: 'bobby' })
        .expect(200);
      expect((await users().findOneBy({ id: bob.id })).name).toBe('bobby');
    });
  });
});
