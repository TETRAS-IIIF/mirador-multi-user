import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { createServer } from 'http';
import { AddressInfo } from 'net';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { ImpersonationService } from '../src/impersonation/impersonation.service';
import { FakeOidcProvider } from './fake-oidc-provider';
import { SubscriptionCheckService } from '../src/subscription-check/subscription-check.service';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { LoginHistoryModule } from '../src/login-history/login-history.module';
import { LoginEvent } from '../src/login-history/entities/login-event.entity';

/**
 * Password login (`POST /auth/login`) and OIDC code exchange
 * (`POST /auth/openid-exchange`) against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- login
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. The identity provider is a fake one on 127.0.0.1
 * used through the real openid-client; mail and settings are mocked;
 * controller, services and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('login (e2e, real DB)', () => {
  const FRONTEND_URL = 'https://mmu.example.org';
  const CALLBACK = `${FRONTEND_URL}/auth/openId-callback`;

  let app: INestApplication;
  let db: DataSource;
  let settings: Record<string, string | undefined>;
  const op = new FakeOidcProvider();
  const impersonation = { impersonateUserData: jest.fn() };
  const previousEnv = { ...process.env };

  const http = () => request(app.getHttpServer());
  /** `GET /auth/oidc/login`: the login cookie and the authorization URL. */
  const startLogin = async (query: Record<string, string> = {}) => {
    const res = await http().get('/auth/oidc/login').query(query).expect(302);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0].split(
      ';',
    )[0];
    const url = new URL(res.headers.location);
    op.idTokenNonce = url.searchParams.get('nonce');
    return { cookie, url, state: url.searchParams.get('state') };
  };
  /** Full login: start, then send the code back with the login cookie. */
  const oidcLogin = async (override: object, status: number) => {
    const { cookie, state } = await startLogin();
    return http()
      .post('/auth/openid-exchange')
      .set('Cookie', cookie)
      .send({ code: 'c', state, iss: op.issuer, ...override })
      .expect(status);
  };
  const login = (body: object) => http().post('/auth/login').send(body);
  const users = () => db.getRepository(User);
  const saveUser = async (
    mail: string,
    password: string,
    extra: Partial<User> = {},
  ) =>
    users().save({
      mail,
      name: mail.split('@')[0],
      password: await bcrypt.hash(password, 4),
      isEmailConfirmed: true,
      ...extra,
    });

  beforeAll(async () => {
    await op.start();
    process.env.JWT_SECRET = 'e2e-login-secret';
    process.env.FRONTEND_URL = FRONTEND_URL;
    process.env.BACKEND_URL = 'http://127.0.0.1';
    process.env.OIDC_ISSUER = op.issuer;
    process.env.OIDC_CLIENT_ID = op.clientId;
    process.env.OIDC_CLIENT_SECRET = 'client-secret';
    delete process.env.OIDC_REDIRECT_URI;
    delete process.env.OIDC_ALLOWED_REDIRECT_URIS;
    delete process.env.SMTP_DOMAIN;

    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
        JwtModule.register({ global: true, secret: 'e2e-login-secret' }),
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
        TypeOrmModule.forFeature([User, UserGroup, LinkUserGroup]),
        LoginHistoryModule,
      ],
      controllers: [AuthController],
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
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        { provide: ImpersonationService, useValue: impersonation },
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
  });

  afterAll(async () => {
    process.env = previousEnv;
    await app?.close();
    await op.stop();
  });

  beforeEach(() => {
    settings = {
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
      [SettingKeys.OPENID_CONNECTION]: 'true',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
    op.reset();
    op.userinfo = {
      sub: 'kc-1',
      email: 'new@example.org',
      email_verified: true,
      name: 'newcomer',
    };
  });

  describe('OIDC login', () => {
    it('starts a login with PKCE S256, state and nonce in an httpOnly cookie', async () => {
      const { cookie, url } = await startLogin();
      expect(cookie).toMatch(/^mmu_oidc_login=/);
      expect(url.searchParams.get('redirect_uri')).toBe(CALLBACK);
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('code_challenge')).toBeTruthy();
      expect(url.searchParams.get('state')).toBeTruthy();
      expect(url.searchParams.get('nonce')).toBeTruthy();
    });

    it('creates the account, sends the PKCE verifier and clears the cookie', async () => {
      const res = await oidcLogin({}, 201);
      expect(typeof res.body.access_token).toBe('string');
      const user = await users().findOneBy({ mail: 'new@example.org' });
      expect(user.isEmailConfirmed).toBe(true);
      expect(op.tokenRequests).toHaveLength(1);
      expect(op.tokenRequests[0].get('code_verifier')).toBeTruthy();
      expect(op.tokenRequests[0].get('redirect_uri')).toBe(CALLBACK);
      expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(
        /^mmu_oidc_login=;/,
      );
    });

    it('answers 401 login_required to a code without login cookie (login started elsewhere)', async () => {
      const res = await http()
        .post('/auth/openid-exchange')
        .send({ code: 'c', redirectUri: CALLBACK })
        .expect(401);
      expect(res.body.error).toBe('login_required');
      expect(res.body.access_token).toBeUndefined();
      expect(op.tokenRequests).toHaveLength(0);
    });

    it('answers 401 login_required to a state mismatch, without using the code', async () => {
      const res = await oidcLogin({ state: 'forged' }, 401);
      expect(res.body.error).toBe('login_required');
      expect(op.tokenRequests).toHaveLength(0);
    });

    it('answers 401 login_required to an ID token with another nonce', async () => {
      op.userinfo = { ...op.userinfo, email: 'nonce@example.org' };
      const { cookie, state } = await startLogin();
      op.idTokenNonce = 'other-nonce';
      const res = await http()
        .post('/auth/openid-exchange')
        .set('Cookie', cookie)
        .send({ code: 'c', state })
        .expect(401);
      expect(res.body.error).toBe('login_required');
      expect(await users().findOneBy({ mail: 'nonce@example.org' })).toBeNull();
    });

    it('answers 401 when the provider refuses the code', async () => {
      op.tokenError = 'invalid_grant';
      const res = await oidcLogin({}, 401);
      expect(res.body.access_token).toBeUndefined();
    });

    it('refuses an OIDC login without an active subscription, before creating the account', async () => {
      // The authorization app's internal status endpoint: not subscribed.
      const statusApp = createServer((_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ active: false, status: 'canceled' }));
      });
      await new Promise<void>((resolve) =>
        statusApp.listen(0, '127.0.0.1', resolve),
      );
      const { port } = statusApp.address() as AddressInfo;
      process.env.SUBSCRIPTION_CHECK_URL = `http://127.0.0.1:${port}`;
      process.env.SUBSCRIPTION_CHECK_TOKEN = 'internal-token';
      process.env.SUBSCRIPTION_PORTAL_URL = 'https://pay.example.org/account';
      process.env.SUBSCRIPTION_CHECK_CACHE_SECONDS = '0';
      op.userinfo = { ...op.userinfo, email: 'nosub@example.org' };
      try {
        const res = await oidcLogin({}, 403);
        expect(res.body.code).toBe('SUBSCRIPTION_REQUIRED');
        expect(res.body.subscriptionUrl).toBe(
          'https://pay.example.org/account',
        );
        expect(res.body.access_token).toBeUndefined();
        expect(
          await users().findOneBy({ mail: 'nosub@example.org' }),
        ).toBeNull();
      } finally {
        for (const key of [
          'SUBSCRIPTION_CHECK_URL',
          'SUBSCRIPTION_CHECK_TOKEN',
          'SUBSCRIPTION_PORTAL_URL',
          'SUBSCRIPTION_CHECK_CACHE_SECONDS',
        ]) {
          delete process.env[key];
        }
        await new Promise((resolve) => statusApp.close(resolve));
      }
    });

    it('answers 404 while OIDC login is disabled', async () => {
      settings[SettingKeys.OPENID_CONNECTION] = 'false';
      await http().get('/auth/oidc/login').expect(404);
      await http()
        .post('/auth/openid-exchange')
        .send({ code: 'c', redirectUri: CALLBACK })
        .expect(404);
      expect(op.discoveryCalls).toBe(0);
    });

    it('refuses a redirect URI outside the allowlist', async () => {
      await http()
        .get('/auth/oidc/login')
        .query({
          redirect_uri: 'https://evil.example.org/auth/openId-callback',
        })
        .expect(400);
      await oidcLogin(
        {
          redirectUri: 'https://evil.example.org/auth/openId-callback',
        },
        400,
      );
      expect(op.tokenRequests).toHaveLength(0);
    });

    it('does not link an existing password account to an unverified email', async () => {
      await saveUser('victim@example.org', 'victim-password');
      op.userinfo = {
        sub: 'kc-2',
        email: 'victim@example.org',
        email_verified: false,
      };
      await oidcLogin({}, 403);
    });

    it('logs into an existing password account when the email is verified', async () => {
      await saveUser('owner@example.org', 'owner-password');
      op.userinfo = {
        sub: 'kc-3',
        email: 'owner@example.org',
        email_verified: true,
      };
      const res = await oidcLogin({}, 201);
      expect(res.body.access_token).toEqual(expect.any(String));
    });

    it('refuses an OIDC login to a suspended account (403 ACCOUNT_SUSPENDED)', async () => {
      await saveUser('paused@example.org', 'paused-password', {
        suspendedAt: new Date(),
      });
      op.userinfo = {
        sub: 'kc-5',
        email: 'paused@example.org',
        email_verified: true,
      };
      const res = await oidcLogin({}, 403);
      expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
      const user = await users().findOneBy({ mail: 'paused@example.org' });
      expect(user.loginCounter).toBe(0);
    });

    it('records each OIDC login: last login date and login count', async () => {
      await saveUser('counted@example.org', 'counted-password');
      op.userinfo = {
        sub: 'kc-4',
        email: 'counted@example.org',
        email_verified: true,
      };
      await oidcLogin({}, 201);
      await oidcLogin({}, 201);
      const user = await users().findOneBy({ mail: 'counted@example.org' });
      expect(user.loginCounter).toBe(2);
      expect(user.lastConnectedAt).toBeInstanceOf(Date);
      // Login history: method, browser, and the network, not the address.
      const events = await db
        .getRepository(LoginEvent)
        .findBy({ userId: user.id });
      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({ method: 'oidc' });
    });
  });

  describe('POST /auth/login', () => {
    it('logs in with the right password', async () => {
      await saveUser('alice@example.org', 'alice-password');
      const res = await login({
        mail: 'alice@example.org',
        password: 'alice-password',
      }).expect(200);
      expect(res.body.access_token).toEqual(expect.any(String));
    });

    it('refuses a wrong password', async () => {
      await login({
        mail: 'alice@example.org',
        password: 'nope-nope',
      }).expect(401);
    });

    it('refuses a suspended account, without saying so to a wrong password', async () => {
      await saveUser('frozen@example.org', 'frozen-password', {
        suspendedAt: new Date(),
      });
      const refused = await login({
        mail: 'frozen@example.org',
        password: 'frozen-password',
      }).expect(403);
      expect(refused.body.code).toBe('ACCOUNT_SUSPENDED');
      const wrong = await login({
        mail: 'frozen@example.org',
        password: 'not-the-password',
      }).expect(401);
      expect(wrong.body.code).toBeUndefined();
      const user = await users().findOneBy({ mail: 'frozen@example.org' });
      expect(user.loginCounter).toBe(0);
    });

    it('counts password logins, but not refused ones', async () => {
      await saveUser('carol@example.org', 'carol-password');
      for (const password of [
        'carol-password',
        'wrong-one',
        'carol-password',
      ]) {
        await login({ mail: 'carol@example.org', password }).set(
          'User-Agent',
          'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
        );
      }
      const user = await users().findOneBy({ mail: 'carol@example.org' });
      expect(user.loginCounter).toBe(2);
      expect(user.lastConnectedAt).toBeInstanceOf(Date);
      // Login history: refused logins are not recorded either.
      const events = await db
        .getRepository(LoginEvent)
        .findBy({ userId: user.id });
      expect(events).toHaveLength(2);
      for (const event of events) {
        expect(event).toMatchObject({
          method: 'password',
          userAgent: expect.stringContaining('Firefox/140.0'),
        });
        // 127.0.0.1 (or ::ffff:127.0.0.1) stored as its /24 network.
        expect(['127.0.0.0', '0:0:0::']).toContain(event.network);
      }
    });

    it('refuses an empty password on an account created by OIDC', async () => {
      op.userinfo = {
        sub: 'kc-4',
        email: 'oidc-only@example.org',
        email_verified: true,
        name: 'oidconly',
      };
      await oidcLogin({}, 201);
      await login({ mail: 'oidc-only@example.org', password: '' }).expect(401);
    });

    it('refuses password login when CLASSIC_AUTHENTICATION is off', async () => {
      await saveUser('bob@example.org', 'bob-password');
      settings[SettingKeys.CLASSIC_AUTHENTICATION] = 'false';
      await login({
        mail: 'bob@example.org',
        password: 'bob-password',
      }).expect(403);
    });

    it('still lets an admin log in when CLASSIC_AUTHENTICATION is off', async () => {
      await saveUser('root@example.org', 'root-password', { _isAdmin: true });
      settings[SettingKeys.CLASSIC_AUTHENTICATION] = 'false';
      await login({
        mail: 'root@example.org',
        password: 'root-password',
      }).expect(200);
    });

    it('keeps impersonation login working when CLASSIC_AUTHENTICATION is off', async () => {
      settings[SettingKeys.CLASSIC_AUTHENTICATION] = 'false';
      impersonation.impersonateUserData.mockResolvedValue({
        access_token: 'impersonation-jwt',
      });
      const res = await login({
        mail: '',
        password: '',
        isImpersonate: 'token',
      }).expect(200);
      expect(res.body.access_token).toEqual(expect.any(String));
    });
  });
});
