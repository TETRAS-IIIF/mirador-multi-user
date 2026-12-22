import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
// Auth first: importing it after the link-user-group module hits an import
// cycle and leaves LinkUserGroupService undefined for AuthService.
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { LinkUserGroupController } from '../src/LinkModules/link-user-group/link-user-group.controller';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { UsersController } from '../src/BaseEntities/users/users.controller';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { ImpersonationService } from '../src/impersonation/impersonation.service';
import { SubscriptionCheckService } from '../src/subscription-check/subscription-check.service';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * No route returns a user's password hash or reset token, while login,
 * password reset and password change keep working. Real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- user-secrets
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Mail sending, metadata formats and settings are
 * mocked; controllers, user services and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

const SECRET_KEYS = ['password', 'resetToken'];

/** Paths of every `password` / `resetToken` key in a JSON body. */
const secretPaths = (value: unknown, at = '$'): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => secretPaths(item, `${at}[${i}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => [
      ...(SECRET_KEYS.includes(key) ? [`${at}.${key}`] : []),
      ...secretPaths(item, `${at}.${key}`),
    ]);
  }
  return [];
};

describeDb('user secrets in responses (e2e, real DB)', () => {
  const SECRET = 'e2e-user-secrets';

  let app: INestApplication;
  let db: DataSource;
  let settings: Record<string, string | undefined>;
  const previousEnv = {
    smtp: process.env.SMTP_DOMAIN,
    jwt: process.env.JWT_SECRET,
    mailJwt: process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET,
  };

  const email = {
    sendConfirmationEmail: jest.fn(),
    sendMail: jest.fn(),
    sendResetPasswordLink: jest.fn(),
  };

  const http = () => request(app.getHttpServer());
  const users = () => db.getRepository(User);
  /** Stored row, secrets included, to compare with what routes return. */
  const storedUser = (mail: string) =>
    users()
      .createQueryBuilder('user')
      .addSelect(['user.password', 'user.resetToken'])
      .where({ mail })
      .getOne();

  /** No secret key anywhere in the body, and no stored secret in its text. */
  const expectNoSecrets = async (res: request.Response, mails: string[]) => {
    expect(secretPaths(res.body)).toEqual([]);
    for (const mail of mails) {
      const row = await storedUser(mail);
      expect(row.password).toBeTruthy();
      expect(res.text).not.toContain(row.password);
      if (row.resetToken) expect(res.text).not.toContain(row.resetToken);
    }
  };

  const signUp = (mail: string, password = 'correct-horse-battery') =>
    http()
      .post('/link-user-group/user')
      .send({ mail, name: mail.split('@')[0], password });
  const login = (mail: string, password: string) =>
    http().post('/auth/login').send({ mail, password });
  const tokenOf = async (mail: string, password = 'correct-horse-battery') =>
    (await login(mail, password).expect(200)).body.access_token as string;

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET = `${SECRET}-mail`;
    // No SMTP server: new accounts are confirmed at once and can log in.
    delete process.env.SMTP_DOMAIN;
    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
        JwtModule.register({ secret: SECRET }),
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
      controllers: [LinkUserGroupController, AuthController, UsersController],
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
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        AuthService,
        SubscriptionCheckService,
        { provide: EmailServerService, useValue: email },
        { provide: ImpersonationService, useValue: {} },
        {
          provide: LinkMetadataFormatGroupService,
          useValue: { createMetadataFormat: jest.fn() },
        },
        {
          provide: SettingsService,
          useValue: {
            get: async (key: string) => settings[key] ?? null,
            isAdmin: async (id: number) =>
              (await users().findOneBy({ id }))?._isAdmin,
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();
    db = moduleRef.get(DataSource);
  });

  afterAll(async () => {
    process.env.SMTP_DOMAIN = previousEnv.smtp;
    process.env.JWT_SECRET = previousEnv.jwt;
    process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET = previousEnv.mailJwt;
    await app?.close();
  });

  beforeEach(() => {
    settings = {
      [SettingKeys.ALLOW_NEW_USER]: 'true',
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
    email.sendResetPasswordLink.mockClear();
  });

  it('sign-up response carries no password hash', async () => {
    const res = await signUp('alice@example.org').expect(201);
    expect(res.body.mail).toBe('alice@example.org');
    expect(res.body.id).toEqual(expect.any(Number));
    await expectNoSecrets(res, ['alice@example.org']);
  });

  it('login works with the right password only', async () => {
    await signUp('bob@example.org').expect(201);
    expect(await tokenOf('bob@example.org')).toEqual(expect.any(String));
    await login('bob@example.org', 'wrong-password-123').expect(401);
  });

  it('admin user list carries no password hash nor reset token', async () => {
    await signUp('admin@example.org').expect(201);
    await users().update({ mail: 'admin@example.org' }, { _isAdmin: true });
    await signUp('carol@example.org').expect(201);
    // Give carol a pending reset token: it must not be listed either.
    await http()
      .post('/auth/forgot-password')
      .send({ email: 'carol@example.org' })
      .expect(200);
    expect((await storedUser('carol@example.org')).resetToken).toBeTruthy();

    const res = await http()
      .get('/link-user-group/users')
      .set('Authorization', `Bearer ${await tokenOf('admin@example.org')}`)
      .expect(200);
    expect(res.body.map((u: User) => u.mail)).toEqual(
      expect.arrayContaining(['admin@example.org', 'carol@example.org']),
    );
    await expectNoSecrets(res, ['admin@example.org', 'carol@example.org']);
  });

  it('group members and profile carry no secrets', async () => {
    await signUp('dave@example.org').expect(201);
    const token = await tokenOf('dave@example.org');
    const dave = await users().findOneBy({ mail: 'dave@example.org' });
    const link = await db.getRepository(LinkUserGroup).findOne({
      where: { user: { id: dave.id } },
      relations: { user_group: true },
    });

    const members = await http()
      .get(`/link-user-group/users/${link.user_group.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(members.body[0].user.mail).toBe('dave@example.org');
    await expectNoSecrets(members, ['dave@example.org']);

    const profile = await http()
      .get('/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(profile.body.mail).toBe('dave@example.org');
    await expectNoSecrets(profile, ['dave@example.org']);
  });

  it('password reset still works and clears the token', async () => {
    await signUp('erin@example.org').expect(201);
    await http()
      .post('/auth/forgot-password')
      .send({ email: 'erin@example.org' })
      .expect(200);
    // The neutral answer comes before the mail is sent: wait for it.
    for (
      let i = 0;
      i < 50 && !email.sendResetPasswordLink.mock.calls.length;
      i++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const { token } = email.sendResetPasswordLink.mock.calls[0][0];

    await http()
      .post('/auth/reset-password')
      .send({ token: 'not-the-token', password: 'brand-new-password' })
      .expect(400);
    await http()
      .post('/auth/reset-password')
      .send({ token, password: 'brand-new-password' })
      .expect(200);

    expect((await storedUser('erin@example.org')).resetToken).toBeNull();
    await tokenOf('erin@example.org', 'brand-new-password');
    await login('erin@example.org', 'correct-horse-battery').expect(401);
  });

  it('password change still works', async () => {
    await signUp('frank@example.org').expect(201);
    const token = await tokenOf('frank@example.org');
    const update = (body: object) =>
      http()
        .patch('/users/update')
        .set('Authorization', `Bearer ${token}`)
        .send(body);

    await update({
      oldPassword: 'wrong-password-123',
      newPassword: 'another-password',
      confirmPassword: 'another-password',
    }).expect(401);
    await login('frank@example.org', 'correct-horse-battery').expect(200);

    const res = await update({
      oldPassword: 'correct-horse-battery',
      newPassword: 'another-password',
      confirmPassword: 'another-password',
    }).expect(200);
    await expectNoSecrets(res, ['frank@example.org']);
    await tokenOf('frank@example.org', 'another-password');
    await login('frank@example.org', 'correct-horse-battery').expect(401);
  });
});
