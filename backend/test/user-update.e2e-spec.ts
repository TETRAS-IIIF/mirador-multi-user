import * as path from 'path';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UsersController } from '../src/BaseEntities/users/users.controller';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * PATCH /users/update against a real MariaDB. Needs a throwaway database:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- user-update
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Only the mail sender is mocked.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('PATCH /users/update (e2e, real DB)', () => {
  const SECRET = 'e2e-user-update-secret';
  const OLD = 'old-password';

  let app: INestApplication;
  let users: Repository<User>;
  let jwt: JwtService;
  const sendConfirmationEmail = jest.fn();
  const smtp = process.env.SMTP_DOMAIN;

  const http = () => request(app.getHttpServer());
  const tokenFor = (user: User) =>
    jwt.signAsync(
      { sub: user.id, user: user.name, isEmailConfirmed: true },
      { secret: SECRET },
    );
  const patch = async (user: User, body: object) =>
    http()
      .patch('/users/update')
      .set('Authorization', `Bearer ${await tokenFor(user)}`)
      .send(body);
  // Secret columns are not selected by default: ask for them here.
  const reload = (user: User) =>
    users
      .createQueryBuilder('user')
      .addSelect(['user.password', 'user.resetToken'])
      .where({ id: user.id })
      .getOneOrFail();

  let alice: User;
  let oidc: User;

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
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
          // User pulls in groups, projects, media...: load every entity.
          entities: [path.join(__dirname, '../src/**/*.entity.ts')],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([User]),
      ],
      controllers: [UsersController],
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
        UsersService,
        { provide: EmailServerService, useValue: { sendConfirmationEmail } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();
    users = moduleRef.get(DataSource).getRepository(User);
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
    if (smtp === undefined) delete process.env.SMTP_DOMAIN;
    else process.env.SMTP_DOMAIN = smtp;
  });

  beforeEach(async () => {
    process.env.SMTP_DOMAIN = 'smtp.example.org';
    sendConfirmationEmail.mockReset();
    await users.query('DELETE FROM user');
    alice = await users.save({
      mail: 'alice@example.org',
      name: 'alice',
      password: await bcrypt.hash(OLD, 4),
      isEmailConfirmed: true,
    });
    oidc = await users.save({
      mail: 'oidc@example.org',
      name: 'oidc-user',
      password: '',
      isEmailConfirmed: true,
    });
  });

  it('needs a token', async () => {
    await http().patch('/users/update').send({ name: 'x' }).expect(401);
  });

  it('refuses a wrong old password, even with a differing confirm', async () => {
    for (const confirmPassword of ['new-password', 'something-else']) {
      await patch(alice, {
        oldPassword: 'wrong-password',
        newPassword: 'new-password',
        confirmPassword,
      }).then((res) => expect(res.status).toBe(401));
    }
    const after = await reload(alice);
    expect(await bcrypt.compare(OLD, after.password)).toBe(true);
  });

  it('refuses a confirm that differs from the new password', async () => {
    const res = await patch(alice, {
      oldPassword: OLD,
      newPassword: 'new-password',
      confirmPassword: 'other-password',
    });
    expect(res.status).toBe(400);
    const after = await reload(alice);
    expect(await bcrypt.compare(OLD, after.password)).toBe(true);
  });

  it('changes the password with the right old one, stored hashed', async () => {
    await patch(alice, {
      oldPassword: OLD,
      newPassword: 'new-password',
      confirmPassword: 'new-password',
    }).then((res) => expect(res.status).toBe(200));
    const after = await reload(alice);
    expect(after.password).not.toBe('new-password');
    expect(await bcrypt.compare('new-password', after.password)).toBe(true);
  });

  it('refuses fields a user may not set on their own account', async () => {
    for (const extra of [
      { password: 'plain-text' },
      { isEmailConfirmed: false },
      { _isAdmin: true },
      { resetToken: 'x' },
      { loginCounter: 99 },
      { termsValidatedAt: '2020-01-01' },
    ]) {
      const res = await patch(alice, { name: 'alice2', ...extra });
      expect(res.status).toBe(400);
    }
    const after = await reload(alice);
    expect(after).toMatchObject({
      name: 'alice',
      _isAdmin: false,
      isEmailConfirmed: true,
      loginCounter: 0,
      resetToken: null,
    });
    expect(await bcrypt.compare(OLD, after.password)).toBe(true);
  });

  it('saves the settings form as the UI sends it', async () => {
    const res = await patch(alice, {
      name: 'alice-renamed',
      mail: 'alice@example.org',
      oldPassword: '',
      newPassword: '',
      confirmPassword: '',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      updated: true,
      mailConfirmationRequired: false,
    });
    const after = await reload(alice);
    expect(after.name).toBe('alice-renamed');
    expect(after.isEmailConfirmed).toBe(true);
    expect(sendConfirmationEmail).not.toHaveBeenCalled();
  });

  it('refuses a mail change without the right current password', async () => {
    for (const body of [
      { mail: 'alice.new@example.org' },
      { mail: 'alice.new@example.org', oldPassword: '' },
      { mail: 'alice.new@example.org', oldPassword: 'wrong-password' },
    ]) {
      const res = await patch(alice, {
        name: 'alice',
        newPassword: '',
        confirmPassword: '',
        ...body,
      });
      expect(res.status).toBe(401);
    }
    const after = await reload(alice);
    expect(after.mail).toBe('alice@example.org');
    expect(after.isEmailConfirmed).toBe(true);
    expect(sendConfirmationEmail).not.toHaveBeenCalled();
  });

  it('unconfirms a changed mail and sends a confirmation link', async () => {
    const res = await patch(alice, {
      name: 'alice',
      mail: 'alice.new@example.org',
      oldPassword: OLD,
      newPassword: '',
      confirmPassword: '',
    });
    expect(res.status).toBe(200);
    expect(res.body.mailConfirmationRequired).toBe(true);
    const after = await reload(alice);
    expect(after.mail).toBe('alice.new@example.org');
    expect(after.isEmailConfirmed).toBe(false);
    expect(sendConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'alice.new@example.org' }),
    );
  });

  it('refuses a mail already used by another account', async () => {
    const res = await patch(alice, {
      mail: 'oidc@example.org',
      oldPassword: OLD,
    });
    expect(res.status).toBe(409);
  });

  it('lets an OIDC user (no local password) update their name', async () => {
    const res = await patch(oidc, {
      name: 'oidc-renamed',
      mail: 'oidc@example.org',
      oldPassword: '',
      newPassword: '',
      confirmPassword: '',
    });
    expect(res.status).toBe(200);
    expect((await reload(oidc)).name).toBe('oidc-renamed');
  });

  it('refuses a mail or password change for an OIDC user', async () => {
    await patch(oidc, { mail: 'elsewhere@example.org' }).then((res) =>
      expect(res.status).toBe(400),
    );
    await patch(oidc, {
      oldPassword: '',
      newPassword: 'new-password',
      confirmPassword: 'new-password',
    }).then((res) => expect(res.status).toBe(400));
    const after = await reload(oidc);
    expect(after.mail).toBe('oidc@example.org');
    expect(after.password).toBe('');
  });
});
