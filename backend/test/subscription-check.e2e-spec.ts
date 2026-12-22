import { noPlansModule } from '../src/plans/no-plans.testing';
import { UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  Controller,
  Get,
  Global,
  INestApplication,
  Module,
  UseGuards,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import * as http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { ImpersonationService } from '../src/impersonation/impersonation.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { AuthGuard } from '../src/auth/auth.guard';
import { TokenVersionService } from '../src/token-version/token-version.service';

// A feature module that does not import SubscriptionCheckModule itself, like
// every other module of the app: its guard must still run the check.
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

// Token revocation has its own e2e suite (real database): accept every token.
@Global()
@Module({
  providers: [
    { provide: TokenVersionService, useValue: { checkToken: async () => {} } },
  ],
  exports: [TokenVersionService],
})
class AcceptingTokenVersionModule {}

/**
 * Optional subscription check, end to end over HTTP: real controller, guard,
 * JWT and check service; the authorization app is a local HTTP server and the
 * user store is mocked (no database needed).
 */
describe('subscription check (e2e)', () => {
  const SECRET = 'e2e-subscription-secret';
  const INTERNAL_TOKEN = 'e2e-internal-token';
  const ENV_KEYS = [
    'JWT_SECRET',
    'SUBSCRIPTION_CHECK_URL',
    'SUBSCRIPTION_CHECK_TOKEN',
    'SUBSCRIPTION_CHECK_FAIL_OPEN',
    'SUBSCRIPTION_CHECK_CACHE_SECONDS',
    'SUBSCRIPTION_PORTAL_URL',
  ];
  const saved: Record<string, string | undefined> = {};

  const users: Record<string, any> = {
    'member@example.org': { id: 1, _isAdmin: false },
    'admin@example.org': { id: 2, _isAdmin: true },
    // Never answered for before the outage tests: nothing cached.
    'unknown@example.org': { id: 3, _isAdmin: false },
    'other@example.org': { id: 4, _isAdmin: false },
  };
  const userByMail = (mail: string) =>
    users[mail]
      ? {
          ...users[mail],
          mail,
          name: mail.split('@')[0],
          password: 'hash',
          isEmailConfirmed: true,
          termsValidatedAt: null,
          loginCounter: 0,
          preferredLanguage: 'en',
        }
      : null;

  // Fake authorization app: GET /internal/subscription-status?email=…
  let active: Record<string, boolean> = {};
  let calls: string[] = [];
  let authApp: http.Server;
  let authAppUrl: string;

  let app: INestApplication;
  const httpClient = () => request(app.getHttpServer());
  const login = (mail: string) =>
    httpClient().post('/auth/login').send({ mail, password: 'secret' });

  beforeAll(async () => {
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.JWT_SECRET = SECRET;

    authApp = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (req.headers['x-internal-token'] !== INTERNAL_TOKEN) {
        res.writeHead(401).end();
        return;
      }
      const email = url.searchParams.get('email');
      calls.push(email);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          active: Boolean(active[email]),
          status: active[email] ? 'active' : 'canceled',
          currentPeriodEnd: null,
        }),
      );
    });
    await new Promise<void>((resolve) =>
      authApp.listen(0, '127.0.0.1', resolve),
    );
    authAppUrl = `http://127.0.0.1:${(authApp.address() as AddressInfo).port}`;

    // eslint-disable-next-line @typescript-eslint/no-require-imports -- spy on the module object the service uses
    jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
        JwtModule.register({ global: true, secret: SECRET }),
        SubscriptionCheckModule,
        AcceptingTokenVersionModule,
        ProtectedModule,
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
        {
          provide: UsersService,
          useValue: {
            findOneByMail: async (mail: string) => userByMail(mail),
            findOneByMailWithSecrets: async (mail: string) => userByMail(mail),
            findOne: async (id: number) =>
              userByMail(
                Object.keys(users).find((mail) => users[mail].id === id),
              ),
            updateUser: async () => undefined,
            recordLogin: async () => undefined,
          },
        },
        {
          provide: EmailServerService,
          useValue: {
            sendMail: jest.fn(),
            sendInternalServerErrorNotification: jest.fn(),
          },
        },
        {
          provide: ImpersonationService,
          // Single-use exchange: a token without subscription claims.
          useValue: {
            impersonateUserData: async ({ token }: { token: string }) => {
              if (token !== 'impersonation-token') {
                throw new UnauthorizedException();
              }
              const member = userByMail('member@example.org');
              return {
                access_token: await new JwtService({
                  secret: SECRET,
                }).signAsync({
                  sub: member.id,
                  user: member.name,
                  isEmailConfirmed: true,
                }),
              };
            },
          },
        },
        { provide: LinkUserGroupService, useValue: { createUser: jest.fn() } },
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
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((resolve) => authApp?.close(resolve));
    jest.restoreAllMocks();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  beforeEach(() => {
    active = {};
    calls = [];
    delete process.env.SUBSCRIPTION_CHECK_FAIL_OPEN;
    process.env.SUBSCRIPTION_CHECK_URL = authAppUrl;
    process.env.SUBSCRIPTION_CHECK_TOKEN = INTERNAL_TOKEN;
    process.env.SUBSCRIPTION_PORTAL_URL = 'https://pay.example.org/account';
    // No cache between tests: each one sets its own answers.
    process.env.SUBSCRIPTION_CHECK_CACHE_SECONDS = '0';
  });

  it('off: logs in and serves the profile without asking anything', async () => {
    delete process.env.SUBSCRIPTION_CHECK_URL;
    const res = await login('member@example.org').expect(200);
    await httpClient()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${res.body.access_token}`)
      .expect(200);
    expect(calls).toEqual([]);
  });

  it('active subscription: login and authenticated requests work', async () => {
    active['member@example.org'] = true;
    const res = await login('member@example.org').expect(200);
    const profile = await httpClient()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${res.body.access_token}`)
      .expect(200);
    expect(profile.body.mail).toBe('member@example.org');
    expect(calls).toEqual(['member@example.org', 'member@example.org']);
  });

  it('inactive subscription: password login refused with the portal link', async () => {
    const res = await login('member@example.org').expect(403);
    expect(res.body).toMatchObject({
      code: 'SUBSCRIPTION_REQUIRED',
      subscriptionUrl: 'https://pay.example.org/account',
    });
    expect(res.body.access_token).toBeUndefined();
  });

  it('a subscription that ends is refused on the next request', async () => {
    active['member@example.org'] = true;
    const { body } = await login('member@example.org').expect(200);
    active['member@example.org'] = false;
    const res = await httpClient()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${body.access_token}`)
      .expect(403);
    expect(res.body.code).toBe('SUBSCRIPTION_REQUIRED');
  });

  it('applies to guarded routes of other modules', async () => {
    active['member@example.org'] = true;
    const { body } = await login('member@example.org').expect(200);
    const as = () =>
      httpClient()
        .get('/protected')
        .set('Authorization', `Bearer ${body.access_token}`);
    await as().expect(200);
    active['member@example.org'] = false;
    await as().expect(403);
  });

  it('caches the answer within SUBSCRIPTION_CHECK_CACHE_SECONDS', async () => {
    process.env.SUBSCRIPTION_CHECK_CACHE_SECONDS = '300';
    active['member@example.org'] = true;
    const { body } = await login('member@example.org').expect(200);
    for (let i = 0; i < 3; i++) {
      await httpClient()
        .get('/auth/profile')
        .set('Authorization', `Bearer ${body.access_token}`)
        .expect(200);
    }
    expect(calls).toHaveLength(1);
  });

  it('admins are exempt', async () => {
    const res = await login('admin@example.org').expect(200);
    await httpClient()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${res.body.access_token}`)
      .expect(200);
    expect(calls).toEqual([]);
  });

  it('impersonation is exempt', async () => {
    const res = await httpClient()
      .post('/auth/login')
      .send({ mail: '', password: '', isImpersonate: 'impersonation-token' })
      .expect(200);
    await httpClient()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${res.body.access_token}`)
      .expect(200);
    expect(calls).toEqual([]);
  });

  it('unreachable app: refused with 503 by default (fail closed)', async () => {
    process.env.SUBSCRIPTION_CHECK_URL = 'http://127.0.0.1:9';
    const res = await login('unknown@example.org').expect(503);
    expect(res.body.code).toBe('SUBSCRIPTION_CHECK_UNAVAILABLE');
  });

  it('wrong internal token: treated as unavailable', async () => {
    process.env.SUBSCRIPTION_CHECK_TOKEN = 'wrong';
    await login('other@example.org').expect(503);
  });

  it('unreachable app: the last answer seen is reused', async () => {
    active['member@example.org'] = true;
    const { body } = await login('member@example.org').expect(200);
    process.env.SUBSCRIPTION_CHECK_URL = 'http://127.0.0.1:9';
    await httpClient()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${body.access_token}`)
      .expect(200);
    await login('member@example.org').expect(200);
  });

  it('unreachable app with SUBSCRIPTION_CHECK_FAIL_OPEN=true: let in', async () => {
    process.env.SUBSCRIPTION_CHECK_URL = 'http://127.0.0.1:9';
    process.env.SUBSCRIPTION_CHECK_FAIL_OPEN = 'true';
    await login('unknown@example.org').expect(200);
  });

  it('no token is still 401', async () => {
    await httpClient().get('/auth/profile').expect(401);
  });
});
