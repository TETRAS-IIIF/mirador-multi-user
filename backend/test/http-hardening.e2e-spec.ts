import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { applyHttpSecurity } from '../src/config/http-security';
import { setupSwagger } from '../src/config/swagger';
import { throttlerOptions } from '../src/config/throttle';
import { Setting } from '../src/BaseEntities/setting/Entities/setting.entity';
import { SettingsController } from '../src/BaseEntities/setting/setting.controller';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { DatabaseService } from '../src/BaseEntities/database/database.service';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * HTTP hardening: security headers, CORS, rate limits, Swagger exposure and
 * the public/admin split of the settings. The first suites need no database;
 * the settings one runs against a throwaway MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- http-hardening
 */

// The generated Swagger metadata imports every DTO (and jsdom, which Jest
// cannot load); the document is built without it here.
jest.mock('../src/metadata', () => ({
  __esModule: true,
  default: async () => ({}),
}));

const SECRET = 'e2e-hardening-secret';
const FRONTEND = 'https://mmu.example.org';

type Env = Record<string, string | undefined>;

/** AuthController with a fake AuthService, set up like main.ts. */
async function authApp(env: Env) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      noPlansModule,
      JwtModule.register({}),
      ThrottlerModule.forRoot(throttlerOptions(env)),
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
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      {
        provide: AuthService,
        useValue: {
          signIn: async () => ({ access_token: 'token' }),
          findProfile: async (id: number) => ({ id }),
          forgotPassword: async () => undefined,
        },
      },
    ],
  }).compile();
  const app = moduleRef.createNestApplication();
  applyHttpSecurity(app, env);
  await setupSwagger(app, env);
  await app.init();
  return { app, jwt: moduleRef.get(JwtService) };
}

const baseEnv: Env = {
  FRONTEND_URL: FRONTEND,
  JWT_SECRET: SECRET,
  SWAGGER_RELATIVE_PATH: 'api',
  AUTH_THROTTLE_LIMIT: '3',
  THROTTLE_LIMIT: '5',
};

const login = (app: INestApplication, ip = '203.0.113.1') =>
  request(app.getHttpServer())
    .post('/auth/login')
    .set('X-Forwarded-For', ip)
    .send({ mail: 'someone@example.org', password: 'whatever' });

describe('HTTP hardening (e2e)', () => {
  let app: INestApplication;
  let jwt: JwtService;

  beforeEach(async () => {
    ({ app, jwt } = await authApp(baseEnv));
  });
  afterEach(() => app.close());

  it('sends security headers and hides the framework', async () => {
    const res = await login(app).expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['content-security-policy']).toContain(
      "default-src 'self'",
    );
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['cross-origin-resource-policy']).toBeUndefined();
  });

  describe('CORS', () => {
    it('allows the frontend origin', async () => {
      const res = await login(app).set('Origin', FRONTEND).expect(200);
      expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
    });

    it('answers the preflight of the frontend only', async () => {
      const ok = await request(app.getHttpServer())
        .options('/auth/login')
        .set('Origin', FRONTEND)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type,authorization');
      expect(ok.status).toBe(204);
      expect(ok.headers['access-control-allow-origin']).toBe(FRONTEND);

      const refused = await request(app.getHttpServer())
        .options('/auth/login')
        .set('Origin', 'https://evil.example.com')
        .set('Access-Control-Request-Method', 'POST');
      expect(refused.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('gives no CORS header to another origin', async () => {
      const res = await login(app).set('Origin', 'https://evil.example.com');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('still serves server-to-server calls (no Origin)', async () => {
      await login(app).expect(200);
    });

    it('accepts every origin when API_CORS_ORIGINS=*', async () => {
      const open = await authApp({ ...baseEnv, API_CORS_ORIGINS: '*' });
      const res = await login(open.app).set('Origin', 'https://any.example');
      expect(res.headers['access-control-allow-origin']).toBe('*');
      await open.app.close();
    });
  });

  describe('rate limits', () => {
    it('answers 429 after AUTH_THROTTLE_LIMIT logins from one address', async () => {
      for (let i = 0; i < 3; i++) await login(app).expect(200);
      const res = await login(app).expect(429);
      expect(res.headers['retry-after-auth']).toBeDefined();
    });

    it('counts each client address (X-Forwarded-For) separately', async () => {
      for (let i = 0; i < 3; i++) await login(app, '203.0.113.7').expect(200);
      await login(app, '203.0.113.7').expect(429);
      await login(app, '203.0.113.8').expect(200);
    });

    it('applies the strict limit to auth routes only', async () => {
      process.env.JWT_SECRET = SECRET; // read by AuthGuard
      const tokenOf = (sub: number) =>
        jwt.signAsync({ sub, isEmailConfirmed: true }, { secret: SECRET });
      const [alice, bob] = await Promise.all([tokenOf(7), tokenOf(8)]);
      const profile = (token: string, ip = '203.0.113.9') =>
        request(app.getHttpServer())
          .get('/auth/profile')
          .set('X-Forwarded-For', ip)
          .set('Authorization', `Bearer ${token}`);
      // Above the auth limit (3), up to the global one (5)...
      for (let i = 0; i < 5; i++) await profile(alice).expect(200);
      // ...then the global limit, counted per user, whatever the address...
      await profile(alice).expect(429);
      await profile(alice, '198.51.100.1').expect(429);
      // ...so another user behind the same address is not affected.
      await profile(bob).expect(200);
    });

    it('can be switched off with THROTTLE_ENABLED=false', async () => {
      const off = await authApp({ ...baseEnv, THROTTLE_ENABLED: 'false' });
      for (let i = 0; i < 10; i++) await login(off.app).expect(200);
      await off.app.close();
    });
  });

  describe('Swagger', () => {
    it('is served outside production, with assets the CSP allows', async () => {
      const res = await request(app.getHttpServer()).get('/api').expect(200);
      expect(res.text).toContain('swagger-ui');
      // Same-origin scripts only: helmet's default CSP lets them run.
      const scripts = [...res.text.matchAll(/<script[^>]*src="([^"]+)"/g)].map(
        (m) => m[1],
      );
      expect(scripts.length).toBeGreaterThan(0);
      for (const src of scripts) expect(src).not.toMatch(/^https?:/);
      // No inline script (the CSP would block it): every <script> element has
      // a src and nothing but whitespace inside.
      const elements = [
        ...res.text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi),
      ];
      expect(elements.length).toBe(scripts.length);
      for (const [, attributes, body] of elements) {
        expect(attributes).toMatch(/\bsrc=/i);
        expect(body.trim()).toBe('');
      }
      await request(app.getHttpServer()).get('/api-json').expect(200);
    });

    it('is off in production', async () => {
      const prod = await authApp({ ...baseEnv, NODE_ENV: 'production' });
      await request(prod.app.getHttpServer()).get('/api').expect(404);
      await request(prod.app.getHttpServer()).get('/api-json').expect(404);
      await prod.app.close();
    });

    it('can be turned on in production with SWAGGER_ENABLED=true', async () => {
      const prod = await authApp({
        ...baseEnv,
        NODE_ENV: 'production',
        SWAGGER_ENABLED: 'true',
      });
      await request(prod.app.getHttpServer()).get('/api').expect(200);
      await prod.app.close();
    });
  });
});

const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('settings: public vs admin (e2e, real DB)', () => {
  const ADMIN = 1;
  const USER = 2;
  let app: INestApplication;
  let tokens: Record<number, string>;

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    // Rows seeded below instead of from the environment of this process.
    jest.spyOn(SettingsService.prototype, 'onModuleInit').mockResolvedValue();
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
          entities: [Setting],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([Setting]),
      ],
      controllers: [SettingsController],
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
        SettingsService,
        {
          provide: UsersService,
          useValue: {
            findOne: async (id: number) => ({ _isAdmin: id === ADMIN }),
          },
        },
        {
          provide: DatabaseService,
          useValue: {
            getMigrationStatus: async () => ({
              last: { name: 'A1', date: new Date('2026-01-01') },
              pending: ['B2'],
            }),
            getDatabaseSizeMB: async () => 12.5,
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    await moduleRef.get<Repository<Setting>>(getRepositoryToken(Setting)).save(
      [
        ['ALLOW_NEW_USER', 'true'],
        ['ALLOW_PEERTUBE_MEDIA', 'true'],
        ['BUSINESS_ALERT_ACTIVATED', 'false'],
        ['CLASSIC_AUTHENTICATION', 'true'],
        ['DELETE_OIDC_ACCOUNT_ON_ACCOUNT_DELETE', 'false'],
        ['DISABLE_PROJECT_LOCK', 'false'],
        ['MAX_UPLOAD_SIZE', '10'],
        ['OPENID_CONNECTION', 'false'],
        ['TEST_FEATURES', 'false'],
      ].map(([key, value]) => ({ key, value })),
    );
    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const id of [ADMIN, USER]) {
      tokens[id] = await jwt.signAsync(
        { sub: id, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }
  });
  afterAll(() => app?.close());

  const keys = (body: any) => [
    ...body.mutableSettings.map((s: any) => s.key),
    ...body.unMutableSettings.map(([key]: [string]) => key),
  ];

  it('GET /settings gives anyone only what the login page needs', async () => {
    const res = await request(app.getHttpServer()).get('/settings').expect(200);
    expect(keys(res.body).sort()).toEqual(
      [
        'ALLOW_NEW_USER',
        'CLASSIC_AUTHENTICATION',
        'DISABLE_PROJECT_LOCK',
        'INSTANCE_NAME',
        'MAX_UPLOAD_SIZE',
        'OPENID_CONNECTION',
      ].sort(),
    );
    for (const hidden of [
      'DB_SIZE',
      'UPLOAD_FOLDER_SIZE',
      'LAST_MIGRATION',
      'LAST_MIGRATION_NAME',
      'PENDING_MIGRATIONS',
      'BACKEND_LOG_LVL',
      'SWAGGER_URL',
      'ADMIN_MAIL',
    ]) {
      expect(keys(res.body)).not.toContain(hidden);
    }
  });

  it('GET /settings/admin needs a token', async () => {
    await request(app.getHttpServer()).get('/settings/admin').expect(401);
  });

  it('GET /settings/admin refuses a non-admin', async () => {
    await request(app.getHttpServer())
      .get('/settings/admin')
      .set('Authorization', `Bearer ${tokens[USER]}`)
      .expect(403);
  });

  it('GET /settings/admin gives an admin everything', async () => {
    const res = await request(app.getHttpServer())
      .get('/settings/admin')
      .set('Authorization', `Bearer ${tokens[ADMIN]}`)
      .expect(200);
    const all = keys(res.body);
    for (const key of [
      'DB_SIZE',
      'UPLOAD_FOLDER_SIZE',
      'LAST_MIGRATION',
      'LAST_MIGRATION_NAME',
      'PENDING_MIGRATIONS',
      'BACKEND_LOG_LVL',
      'SWAGGER_URL',
      'ADMIN_MAIL',
      'BUSINESS_ALERT_ACTIVATED',
      'ALLOW_NEW_USER',
    ]) {
      expect(all).toContain(key);
    }
  });
});
