import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import {
  Controller,
  Get,
  INestApplication,
  Module,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import request from 'supertest';
import { AuthGuard } from '../src/auth/auth.guard';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { TokenVersionModule } from '../src/token-version/token-version.module';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { ApiTokenModule } from '../src/api-token/api-token.module';
import { ApiToken } from '../src/api-token/entities/api-token.entity';
import {
  ApiTokenAccess,
  NoApiToken,
} from '../src/api-token/api-token.decorators';
import { globalValidationPipeOptions } from '../src/config/validation';
import { IMPERSONATED_BY_CLAIM } from '../src/impersonation/impersonation.constants';

@ApiTokenAccess()
@Controller('content')
class ContentController {
  @UseGuards(AuthGuard)
  @Get()
  read(@Req() req) {
    return { sub: req.user.sub };
  }

  @UseGuards(AuthGuard)
  @Post()
  write(@Req() req) {
    return { sub: req.user.sub };
  }

  @UseGuards(AuthGuard)
  @NoApiToken()
  @Get('admin')
  admin() {
    return { ok: true };
  }
}

@Controller('account')
class AccountController {
  @UseGuards(AuthGuard)
  @Get()
  get() {
    return { ok: true };
  }
}

@Module({ controllers: [ContentController, AccountController] })
class FeatureModule {}

/**
 * Personal access tokens against a real MariaDB. Needs a throwaway database:
 *
 *   DB_HOST=127.0.0.1 E2E_DB_PORT=3436 DB_USER=mmu DB_PASS=mmu \
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- api-tokens --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('API tokens (e2e, real DB)', () => {
  const SECRET = 'e2e-api-token-secret';
  const ENV_KEYS = ['JWT_SECRET', 'SUBSCRIPTION_CHECK_URL'];
  const saved: Record<string, string | undefined> = {};

  let app: INestApplication;
  let users: Repository<User>;
  let tokens: Repository<ApiToken>;
  let jwt: JwtService;
  let tokenVersions: TokenVersionService;
  let counter = 0;

  const http = () => request(app.getHttpServer());
  const as = (token: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`);

  /** A confirmed user and a login token for them. */
  const newUser = async (extra: Partial<User> = {}) => {
    counter += 1;
    const user = await users.save({
      mail: `user${counter}@example.org`,
      name: `user${counter}`,
      password: 'unused',
      isEmailConfirmed: true,
      preferredLanguage: null,
      ...extra,
    } as Partial<User>);
    const session = await jwt.signAsync({
      sub: user.id,
      user: user.name,
      isEmailConfirmed: true,
      tv: 0,
    });
    return { user, session };
  };

  const createToken = async (
    session: string,
    body: Record<string, unknown> = { name: 'script', scope: 'write' },
  ) => {
    const res = await as(session, http().post('/api-tokens').send(body)).expect(
      201,
    );
    return res.body as { token: string; apiToken: { id: number } };
  };

  beforeAll(async () => {
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.JWT_SECRET = SECRET;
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
        ApiTokenModule,
        FeatureModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    const db = moduleRef.get(DataSource);
    users = db.getRepository(User);
    tokens = db.getRepository(ApiToken);
    jwt = moduleRef.get(JwtService);
    tokenVersions = moduleRef.get(TokenVersionService);
  });

  afterAll(async () => {
    await app?.close();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('refuses the token routes without a login', async () => {
    await http().get('/api-tokens').expect(401);
    await http()
      .post('/api-tokens')
      .send({ name: 'x', scope: 'read' })
      .expect(401);
  });

  it('shows the token once, stores only its hash, and lists it without it', async () => {
    const { user, session } = await newUser();
    const { token, apiToken } = await createToken(session);
    expect(token).toMatch(/^mmu_pat_[A-Za-z0-9_-]{43}$/);
    expect(apiToken).not.toHaveProperty('tokenHash');

    const row = await tokens.findOne({
      where: { id: apiToken.id },
      select: { id: true, tokenHash: true, prefix: true, userId: true },
    });
    expect(row.userId).toBe(user.id);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.tokenHash).not.toContain(token.slice(8));
    expect(token.startsWith(row.prefix)).toBe(true);

    const list = await as(session, http().get('/api-tokens')).expect(200);
    expect(list.body).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain(token);
    expect(list.body[0]).not.toHaveProperty('tokenHash');
  });

  it('acts as its owner on content routes, and records its last use', async () => {
    const { user, session } = await newUser();
    const { token, apiToken } = await createToken(session);
    const res = await as(token, http().get('/content')).expect(200);
    expect(res.body).toEqual({ sub: user.id });
    await as(token, http().post('/content')).expect(201);
    const row = await tokens.findOneBy({ id: apiToken.id });
    expect(row.lastUsedAt).toBeInstanceOf(Date);
  });

  it('a read token may only read', async () => {
    const { session } = await newUser();
    const { token } = await createToken(session, {
      name: 'reader',
      scope: 'read',
    });
    await as(token, http().get('/content')).expect(200);
    const res = await as(token, http().post('/content')).expect(403);
    expect(res.body.code).toBe('API_TOKEN_READ_ONLY');
  });

  it('is refused on routes not opened to tokens, the token routes included', async () => {
    const { session } = await newUser();
    const { token } = await createToken(session);
    for (const call of [
      http().get('/account'),
      http().get('/content/admin'),
      http().get('/api-tokens'),
      http().post('/api-tokens').send({ name: 'x', scope: 'write' }),
      http().delete('/api-tokens'),
    ]) {
      const res = await as(token, call).expect(403);
      expect(res.body.code).toBe('API_TOKEN_NOT_ALLOWED');
    }
    // The session still reaches them.
    await as(session, http().get('/account')).expect(200);
  });

  it('refuses unknown, malformed and expired tokens', async () => {
    const { session } = await newUser();
    await as('mmu_pat_unknown', http().get('/content')).expect(401);
    await as('mmu_pat_' + 'A'.repeat(43), http().get('/content')).expect(401);
    const { token, apiToken } = await createToken(session, {
      name: 'short',
      scope: 'read',
      expiresInDays: 1,
    });
    await as(token, http().get('/content')).expect(200);
    await tokens.update(
      { id: apiToken.id },
      { expiresAt: new Date(Date.now() - 1000) },
    );
    await as(token, http().get('/content')).expect(401);
  });

  it('revokes one token, or all, and only the caller’s', async () => {
    const alice = await newUser();
    const bob = await newUser();
    const a1 = await createToken(alice.session);
    const a2 = await createToken(alice.session);
    const b1 = await createToken(bob.session);

    // Bob cannot revoke Alice's token.
    await as(
      bob.session,
      http().delete(`/api-tokens/${a1.apiToken.id}`),
    ).expect(404);
    await as(a1.token, http().get('/content')).expect(200);

    await as(
      alice.session,
      http().delete(`/api-tokens/${a1.apiToken.id}`),
    ).expect(204);
    await as(a1.token, http().get('/content')).expect(401);
    await as(a2.token, http().get('/content')).expect(200);

    const res = await as(alice.session, http().delete('/api-tokens')).expect(
      200,
    );
    expect(res.body).toEqual({ revoked: 1 });
    await as(a2.token, http().get('/content')).expect(401);
    await as(b1.token, http().get('/content')).expect(200);
  });

  it('survives a session revocation, not the deletion of the account', async () => {
    const { user, session } = await newUser();
    const { token } = await createToken(session);
    // What a password change or "log out everywhere" does.
    await tokenVersions.revoke(user.id);
    await as(token, http().get('/content')).expect(200);
    await as(session, http().get('/content')).expect(401);

    await users.delete({ id: user.id });
    await as(token, http().get('/content')).expect(401);
    expect(await tokens.countBy({ userId: user.id })).toBe(0);
  });

  it('is refused while the owner email is unconfirmed', async () => {
    const { user, session } = await newUser();
    const { token } = await createToken(session);
    await users.update({ id: user.id }, { isEmailConfirmed: false });
    await as(token, http().get('/content')).expect(403);
  });

  it('is refused while the owner is suspended, and works again after', async () => {
    const { user, session } = await newUser();
    const { token } = await createToken(session);
    await users.update({ id: user.id }, { suspendedAt: new Date() });
    for (const req of [http().get('/content'), http().post('/content')]) {
      const res = await as(token, req).expect(403);
      expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
    }
    await users.update({ id: user.id }, { suspendedAt: null });
    await as(token, http().get('/content')).expect(200);
  });

  it('cannot be created while impersonating', async () => {
    const { user } = await newUser();
    const impersonation = await jwt.signAsync({
      sub: user.id,
      user: user.name,
      isEmailConfirmed: true,
      tv: 0,
      [IMPERSONATED_BY_CLAIM]: 1,
    });
    await as(
      impersonation,
      http().post('/api-tokens').send({ name: 'x', scope: 'write' }),
    ).expect(403);
  });

  it('validates the request', async () => {
    const { session } = await newUser();
    for (const body of [
      { name: '', scope: 'write' },
      { name: 'x', scope: 'admin' },
      { name: 'x', scope: 'read', expiresInDays: 0 },
      { name: 'x', scope: 'read', expiresInDays: 4000 },
      { name: 'x'.repeat(101), scope: 'read' },
    ]) {
      await as(session, http().post('/api-tokens').send(body)).expect(400);
    }
  });

  it('limits the number of tokens per user', async () => {
    const { session } = await newUser();
    for (let i = 0; i < 20; i += 1) await createToken(session);
    await as(
      session,
      http().post('/api-tokens').send({ name: 'one more', scope: 'read' }),
    ).expect(400);
  });
});
