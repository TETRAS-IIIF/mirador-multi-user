import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { TokenVersionModule } from '../src/token-version/token-version.module';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { LoginHistoryModule } from '../src/login-history/login-history.module';
import { LoginHistoryService } from '../src/login-history/login-history.service';
import {
  LoginEvent,
  LoginMethod,
} from '../src/login-history/entities/login-event.entity';

/**
 * GET /users/me/logins and the history kept per user, against a real
 * MariaDB. Needs a throwaway database:
 *
 *   DB_HOST=127.0.0.1 E2E_DB_PORT=3436 DB_USER=mmu DB_PASS=mmu \
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- login-history --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Recording at login is covered by login.e2e-spec.ts.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('login history (e2e, real DB)', () => {
  const SECRET = 'e2e-login-history-secret';
  const previousEnv = { ...process.env };
  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;
  let history: LoginHistoryService;

  const newUser = async (name: string) => {
    const user = await db.getRepository(User).save({
      mail: `${name}@example.org`,
      name,
      password: 'unused',
      isEmailConfirmed: true,
    } as Partial<User>);
    const token = await jwt.signAsync({
      sub: user.id,
      user: name,
      isEmailConfirmed: true,
      tv: 0,
    });
    return { user, token };
  };
  const list = (token: string) =>
    request(app.getHttpServer())
      .get('/users/me/logins')
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    delete process.env.LOGIN_HISTORY_SIZE;
    const moduleRef = await Test.createTestingModule({
      imports: [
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
        TokenVersionModule,
        SubscriptionCheckModule,
        LoginHistoryModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = moduleRef.get(DataSource);
    jwt = moduleRef.get(JwtService);
    history = moduleRef.get(LoginHistoryService);
  });

  afterAll(async () => {
    process.env = previousEnv;
    await app?.close();
  });

  afterEach(() => {
    delete process.env.LOGIN_HISTORY_SIZE;
  });

  it('needs a login', async () => {
    await request(app.getHttpServer()).get('/users/me/logins').expect(401);
  });

  it("lists the user's own logins, newest first, with the network only", async () => {
    const ada = await newUser('ada');
    const bob = await newUser('bob');
    await history.record(ada.user.id, LoginMethod.PASSWORD, {
      ip: '203.0.113.42',
      userAgent: 'Firefox',
    });
    await history.record(ada.user.id, LoginMethod.OIDC, {
      ip: '2001:db8:abcd:12::7',
      userAgent: ['Chrome', 'ignored'],
    });
    await history.record(bob.user.id, LoginMethod.PASSWORD, {
      ip: '198.51.100.1',
    });

    const res = await list(ada.token).expect(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({
      method: 'oidc',
      network: '2001:db8:abcd::',
      userAgent: 'Chrome',
    });
    expect(res.body[1]).toMatchObject({
      method: 'password',
      network: '203.0.113.0',
      userAgent: 'Firefox',
    });
    expect(JSON.stringify(res.body)).not.toContain('203.0.113.42');
  });

  it('keeps only the latest LOGIN_HISTORY_SIZE logins per user', async () => {
    process.env.LOGIN_HISTORY_SIZE = '3';
    const { user, token } = await newUser('carol');
    for (let i = 1; i <= 5; i += 1) {
      await history.record(user.id, LoginMethod.PASSWORD, {
        userAgent: `agent-${i}`,
      });
    }
    const res = await list(token).expect(200);
    expect(res.body.map((e: LoginEvent) => e.userAgent)).toEqual([
      'agent-5',
      'agent-4',
      'agent-3',
    ]);
  });

  it('records nothing with LOGIN_HISTORY_SIZE=0', async () => {
    process.env.LOGIN_HISTORY_SIZE = '0';
    const { user } = await newUser('dan');
    await history.record(user.id, LoginMethod.PASSWORD);
    expect(
      await db.getRepository(LoginEvent).countBy({ userId: user.id }),
    ).toBe(0);
  });

  it('is deleted with the account', async () => {
    const { user } = await newUser('erin');
    await history.record(user.id, LoginMethod.PASSWORD);
    await db.getRepository(User).delete({ id: user.id });
    expect(
      await db.getRepository(LoginEvent).countBy({ userId: user.id }),
    ).toBe(0);
  });

  it('never throws: a failing insert is only logged', async () => {
    // No such user: the foreign key refuses the row.
    await expect(
      history.record(999999, LoginMethod.PASSWORD),
    ).resolves.toBeUndefined();
  });
});
