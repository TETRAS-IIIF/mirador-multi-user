import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { Issuer } from 'openid-client';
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

jest.mock('openid-client', () => ({ Issuer: { discover: jest.fn() } }));

/**
 * Password login (`POST /auth/login`) and OIDC code exchange
 * (`POST /auth/openid-exchange`) against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- login
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. The identity provider (openid-client), mail and
 * settings are mocked; controller, services and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('login (e2e, real DB)', () => {
  const FRONTEND_URL = 'https://mmu.example.org';
  const CALLBACK = `${FRONTEND_URL}/auth/openId-callback`;

  let app: INestApplication;
  let db: DataSource;
  let settings: Record<string, string | undefined>;
  let providerUser: Record<string, unknown>;
  const callback = jest.fn();
  const impersonation = { impersonateUserData: jest.fn() };
  const previousEnv = { ...process.env };

  const http = () => request(app.getHttpServer());
  const exchange = (body: object) =>
    http().post('/auth/openid-exchange').send(body);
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
    process.env.JWT_SECRET = 'e2e-login-secret';
    process.env.FRONTEND_URL = FRONTEND_URL;
    process.env.OIDC_ISSUER = 'https://idp.example.org/realms/mmu';
    process.env.OIDC_CLIENT_ID = 'mmu';
    process.env.OIDC_CLIENT_SECRET = 'client-secret';
    delete process.env.OIDC_REDIRECT_URI;
    delete process.env.OIDC_ALLOWED_REDIRECT_URIS;
    delete process.env.SMTP_DOMAIN;

    const moduleRef = await Test.createTestingModule({
      imports: [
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
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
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
  });

  beforeEach(() => {
    settings = {
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
      [SettingKeys.OPENID_CONNECTION]: 'true',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
    providerUser = {
      sub: 'kc-1',
      email: 'new@example.org',
      email_verified: true,
      name: 'newcomer',
    };
    callback.mockReset().mockResolvedValue({
      access_token: 'idp-access-token',
      id_token: 'idp-id-token',
      claims: () => ({}),
    });
    (Issuer.discover as jest.Mock).mockResolvedValue({
      Client: jest.fn().mockImplementation(() => ({
        callback,
        userinfo: async () => providerUser,
      })),
    });
  });

  describe('POST /auth/openid-exchange', () => {
    it('creates the account and returns a token for an allowed redirect URI', async () => {
      const res = await exchange({ code: 'c', redirectUri: CALLBACK }).expect(
        201,
      );
      expect(typeof res.body.access_token).toBe('string');
      const user = await users().findOneBy({ mail: 'new@example.org' });
      expect(user.isEmailConfirmed).toBe(true);
      expect(callback).toHaveBeenCalledWith(CALLBACK, expect.anything());
    });

    it('answers 404 when OIDC login is disabled', async () => {
      settings[SettingKeys.OPENID_CONNECTION] = 'false';
      (Issuer.discover as jest.Mock).mockClear();
      await exchange({ code: 'c', redirectUri: CALLBACK }).expect(404);
      expect(Issuer.discover).not.toHaveBeenCalled();
    });

    it('refuses a redirect URI outside the allowlist', async () => {
      (Issuer.discover as jest.Mock).mockClear();
      await exchange({
        code: 'c',
        redirectUri: 'https://evil.example.org/auth/openId-callback',
      }).expect(400);
      expect(Issuer.discover).not.toHaveBeenCalled();
    });

    it('answers 401 when the provider refuses the code', async () => {
      callback.mockRejectedValue(new Error('invalid_grant'));
      const res = await exchange({ code: 'bad', redirectUri: CALLBACK });
      expect(res.status).toBe(401);
      expect(res.body.access_token).toBeUndefined();
    });

    it('does not link an existing password account to an unverified email', async () => {
      await saveUser('victim@example.org', 'victim-password');
      providerUser = {
        sub: 'kc-2',
        email: 'victim@example.org',
        email_verified: false,
      };
      await exchange({ code: 'c', redirectUri: CALLBACK }).expect(403);
    });

    it('logs into an existing password account when the email is verified', async () => {
      await saveUser('owner@example.org', 'owner-password');
      providerUser = {
        sub: 'kc-3',
        email: 'owner@example.org',
        email_verified: true,
      };
      const res = await exchange({ code: 'c', redirectUri: CALLBACK }).expect(
        201,
      );
      expect(res.body.access_token).toEqual(expect.any(String));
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

    it('refuses an empty password on an account created by OIDC', async () => {
      providerUser = {
        sub: 'kc-4',
        email: 'oidc-only@example.org',
        email_verified: true,
        name: 'oidconly',
      };
      await exchange({ code: 'c', redirectUri: CALLBACK }).expect(201);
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
