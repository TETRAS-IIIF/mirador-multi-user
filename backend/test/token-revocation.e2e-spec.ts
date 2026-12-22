import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import {
  Controller,
  Get,
  INestApplication,
  Module,
  UseGuards,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { AuthGuard } from '../src/auth/auth.guard';
import { UsersController } from '../src/BaseEntities/users/users.controller';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { EmailServerService } from '../src/utils/email/email.service';
import { ImpersonationService } from '../src/impersonation/impersonation.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { TokenVersionModule } from '../src/token-version/token-version.module';

// A feature module that does not import TokenVersionModule itself, like
// every other module of the app: its guard must still check the version.
@Controller('protected')
class ProtectedController {
  @UseGuards(AuthGuard)
  @Get()
  get() {
    return { ok: true };
  }
}
@Module({ controllers: [ProtectedController] })
class ProtectedModule {}

/**
 * Login token revocation against a real MariaDB. Needs a throwaway database:
 *
 *   DB_HOST=127.0.0.1 E2E_DB_PORT=3436 DB_USER=mmu DB_PASS=mmu \
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- token-revocation --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Real guard, JWT, controllers, auth and users services
 * and SQL; mails, settings, impersonation and group links are mocked.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('token revocation (e2e, real DB)', () => {
  const SECRET = 'e2e-revocation-secret';
  const ENV_KEYS = [
    'JWT_SECRET',
    'JWT_EMAIL_VERIFICATION_TOKEN_SECRET',
    'TOKEN_VERSION_CACHE_SECONDS',
    'SUBSCRIPTION_CHECK_URL',
  ];
  const saved: Record<string, string | undefined> = {};

  let app: INestApplication;
  let db: DataSource;
  let users: Repository<User>;
  let jwt: JwtService;
  let resetMails: { to: string; token: string }[];

  const http = () => request(app.getHttpServer());
  const asToken = (token: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`);
  const protectedStatus = async (token: string) =>
    (await asToken(token, http().get('/protected'))).status;
  const login = async (mail: string, password: string) => {
    const res = await http()
      .post('/auth/login')
      .send({ mail, password })
      .expect(200);
    return res.body.access_token as string;
  };
  const createUser = async (name: string, password = 'password-1') =>
    users.save({
      mail: `${name}@example.org`,
      name,
      password: await bcrypt.hash(password, 4),
      isEmailConfirmed: true,
      preferredLanguage: null,
    } as Partial<User>);

  beforeAll(async () => {
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.JWT_SECRET = SECRET;
    process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET = 'e2e-mail-secret';
    // Long cache: revocations must still apply at once in this process.
    process.env.TOKEN_VERSION_CACHE_SECONDS = '600';
    delete process.env.SUBSCRIPTION_CHECK_URL;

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
          entities: [__dirname + '/../src/**/*.entity.ts'],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([User]),
        SubscriptionCheckModule,
        TokenVersionModule,
        ProtectedModule,
      ],
      controllers: [AuthController, UsersController],
      providers: [
        AuthService,
        UsersService,
        {
          provide: EmailServerService,
          useValue: {
            sendMail: jest.fn(),
            sendInternalServerErrorNotification: jest.fn(),
            sendResetPasswordLink: async (mail: {
              to: string;
              token: string;
            }) => {
              resetMails.push(mail);
            },
          },
        },
        { provide: ImpersonationService, useValue: {} },
        { provide: LinkUserGroupService, useValue: {} },
        {
          provide: SettingsService,
          // Password login on, every other setting off.
          useValue: {
            get: async (key: string) =>
              key === SettingKeys.CLASSIC_AUTHENTICATION ? 'true' : 'false',
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = moduleRef.get(DataSource);
    users = db.getRepository(User);
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  beforeEach(() => {
    resetMails = [];
  });

  it('refuses requests without a token', async () => {
    await http().get('/protected').expect(401);
  });

  it('issues tokens with the tv claim and accepts them', async () => {
    await createUser('alice');
    const token = await login('alice@example.org', 'password-1');
    expect(jwt.decode(token)).toMatchObject({ tv: 0 });
    expect(await protectedStatus(token)).toBe(200);
  });

  it('accepts a token without tv (issued before the upgrade) as version 0', async () => {
    const user = await createUser('legacy');
    const legacy = await jwt.signAsync({
      sub: user.id,
      user: user.name,
      isEmailConfirmed: true,
    });
    expect(await protectedStatus(legacy)).toBe(200);

    // ... until the user's tokens are revoked.
    await asToken(legacy, http().post('/auth/logout-all')).expect(200);
    expect(await protectedStatus(legacy)).toBe(401);
  });

  it('a password change revokes the other sessions, keeps this one and no other user', async () => {
    await createUser('bob');
    await createUser('carol');
    const bobLaptop = await login('bob@example.org', 'password-1');
    const bobPhone = await login('bob@example.org', 'password-1');
    const carol = await login('carol@example.org', 'password-1');

    const res = await asToken(
      bobLaptop,
      http().patch('/users/update').send({
        oldPassword: 'password-1',
        newPassword: 'password-number-2',
        confirmPassword: 'password-number-2',
      }),
    ).expect(200);
    const renewed = res.body.access_token;
    expect(jwt.decode(renewed)).toMatchObject({ tv: 1 });

    expect(await protectedStatus(bobPhone)).toBe(401);
    expect(await protectedStatus(bobLaptop)).toBe(401);
    expect(await protectedStatus(renewed)).toBe(200);
    expect(await protectedStatus(carol)).toBe(200);

    const fresh = await login('bob@example.org', 'password-number-2');
    expect(await protectedStatus(fresh)).toBe(200);
  });

  it('an update without password or email change keeps the tokens', async () => {
    await createUser('dave');
    const token = await login('dave@example.org', 'password-1');
    const res = await asToken(
      token,
      http()
        .patch('/users/update')
        .send({ name: 'dave2', mail: 'dave@example.org' }),
    ).expect(200);
    expect(res.body.access_token).toBeUndefined();
    expect(await protectedStatus(token)).toBe(200);
  });

  it('an email change revokes the tokens', async () => {
    await createUser('erin');
    const other = await login('erin@example.org', 'password-1');
    const current = await login('erin@example.org', 'password-1');
    const res = await asToken(
      current,
      http()
        .patch('/users/update')
        .send({ mail: 'erin2@example.org', oldPassword: 'password-1' }),
    ).expect(200);
    expect(await protectedStatus(other)).toBe(401);
    expect(await protectedStatus(res.body.access_token)).toBe(200);
  });

  it('a password reset by email revokes the tokens', async () => {
    await createUser('frank');
    const token = await login('frank@example.org', 'password-1');
    await http()
      .post('/auth/forgot-password')
      .send({ email: 'frank@example.org' })
      .expect(200);
    // The neutral answer comes before the mail is sent: wait for it.
    for (let i = 0; i < 50 && resetMails.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(resetMails).toHaveLength(1);
    await http()
      .post('/auth/reset-password')
      .send({ token: resetMails[0].token, password: 'password-number-3' })
      .expect(200);
    expect(await protectedStatus(token)).toBe(401);
    expect(
      await protectedStatus(
        await login('frank@example.org', 'password-number-3'),
      ),
    ).toBe(200);
  });

  it('log out everywhere revokes every token of the user only', async () => {
    await createUser('grace');
    await createUser('heidi');
    const a = await login('grace@example.org', 'password-1');
    const b = await login('grace@example.org', 'password-1');
    const heidi = await login('heidi@example.org', 'password-1');

    const res = await asToken(a, http().post('/auth/logout-all')).expect(200);
    expect(res.body).toEqual({ url: null }); // no OpenID Connect logout
    expect(await protectedStatus(a)).toBe(401);
    expect(await protectedStatus(b)).toBe(401);
    expect(await protectedStatus(heidi)).toBe(200);
    await asToken(a, http().post('/auth/logout-all')).expect(401);

    expect(
      await protectedStatus(await login('grace@example.org', 'password-1')),
    ).toBe(200);
  });

  it('refuses the tokens of a deleted user', async () => {
    const user = await createUser('ivan');
    const token = await login('ivan@example.org', 'password-1');
    expect(await protectedStatus(token)).toBe(200); // now cached
    await app.get(UsersService).deleteUser(user.id);
    expect(await protectedStatus(token)).toBe(401);
  });

  it('refuses a user whose email is no longer confirmed', async () => {
    process.env.TOKEN_VERSION_CACHE_SECONDS = '0';
    try {
      const user = await createUser('judy');
      const token = await login('judy@example.org', 'password-1');
      await users.update(user.id, { isEmailConfirmed: false });
      const res = await asToken(token, http().get('/protected')).expect(403);
      expect(res.body.code).toBe('EMAIL_NOT_CONFIRMED');
    } finally {
      process.env.TOKEN_VERSION_CACHE_SECONDS = '600';
    }
  });

  it('refuses a token with a forged higher version', async () => {
    const user = await createUser('mallory');
    const forged = await jwt.signAsync({
      sub: user.id,
      isEmailConfirmed: true,
      tv: 5,
    });
    expect(await protectedStatus(forged)).toBe(401);
  });
});
