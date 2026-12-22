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
import { UsersController } from '../src/BaseEntities/users/users.controller';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { LinkUserGroupController } from '../src/LinkModules/link-user-group/link-user-group.controller';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { ImpersonationService } from '../src/impersonation/impersonation.service';
import { NEUTRAL_EMAIL_ANSWER } from '../src/auth/dto/email-request.dto';
import { SubscriptionCheckService } from '../src/subscription-check/subscription-check.service';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Account enumeration and password policy against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- password-policy
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Mail and settings are mocked; controllers, guards,
 * services and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('password policy and account enumeration (e2e, real DB)', () => {
  const SECRET = 'e2e-password-policy-secret';
  const MAIL_SECRET = 'e2e-password-policy-mail-secret';

  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;
  let settings: Record<string, string | undefined>;
  const previousEnv = { ...process.env };

  const email = {
    sendMail: jest.fn(),
    sendConfirmationEmail: jest.fn(),
    sendResetPasswordLink: jest.fn(),
    sendInternalServerErrorNotification: jest.fn(),
  };

  const http = () => request(app.getHttpServer());
  const users = () => db.getRepository(User);
  const flush = () => new Promise((resolve) => setTimeout(resolve, 50));
  const tokenFor = (user: User) =>
    jwt.sign(
      { sub: user.id, user: user.name, isEmailConfirmed: true },
      { secret: SECRET },
    );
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
  const login = (mail: string, password: string) =>
    http().post('/auth/login').send({ mail, password });

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET = MAIL_SECRET;
    process.env.SMTP_DOMAIN = 'smtp.example.org';
    delete process.env.PASSWORD_MIN_LENGTH;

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
        TypeOrmModule.forFeature([User, UserGroup, LinkUserGroup]),
      ],
      controllers: [AuthController, UsersController, LinkUserGroupController],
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
        { provide: ImpersonationService, useValue: {} },
        { provide: EmailServerService, useValue: email },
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
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    process.env = previousEnv;
    await app?.close();
  });

  beforeEach(() => {
    settings = {
      [SettingKeys.ALLOW_NEW_USER]: 'true',
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
    Object.values(email).forEach((fn) => fn.mockReset());
  });

  describe('POST /auth/forgot-password', () => {
    it('gives the same answer for a known and an unknown email', async () => {
      await saveUser('known@example.org', 'an old password');

      const known = await http()
        .post('/auth/forgot-password')
        .send({ email: 'known@example.org' })
        .expect(200);
      const unknown = await http()
        .post('/auth/forgot-password')
        .send({ email: 'nobody@example.org' })
        .expect(200);

      expect(known.body).toEqual(NEUTRAL_EMAIL_ANSWER);
      expect(unknown.body).toEqual(known.body);
      expect(JSON.stringify(unknown.body)).not.toContain('nobody');

      await flush();
      expect(email.sendResetPasswordLink).toHaveBeenCalledTimes(1);
      expect(email.sendResetPasswordLink).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'known@example.org' }),
      );
    });

    it('still answers 200 when the mail cannot be sent', async () => {
      await saveUser('smtp-down@example.org', 'an old password');
      email.sendResetPasswordLink.mockRejectedValue(new Error('SMTP down'));

      const res = await http()
        .post('/auth/forgot-password')
        .send({ email: 'smtp-down@example.org' })
        .expect(200);
      expect(res.body).toEqual(NEUTRAL_EMAIL_ANSWER);
      await flush();
    });

    it('refuses a body without email (400)', async () => {
      await http().post('/auth/forgot-password').send({}).expect(400);
    });
  });

  describe('resend confirmation link', () => {
    it('POST gives the same answer for a known and an unknown email', async () => {
      await saveUser('unconfirmed@example.org', 'an old password', {
        isEmailConfirmed: false,
      });

      const known = await http()
        .post('/link-user-group/resend-confirmation-link')
        .send({ email: 'unconfirmed@example.org', language: 'fr' })
        .expect(200);
      const unknown = await http()
        .post('/link-user-group/resend-confirmation-link')
        .send({ email: 'ghost@example.org', language: 'fr' })
        .expect(200);

      expect(known.body).toEqual(NEUTRAL_EMAIL_ANSWER);
      expect(unknown.body).toEqual(known.body);

      await flush();
      expect(email.sendConfirmationEmail).toHaveBeenCalledTimes(1);
      expect(email.sendConfirmationEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'unconfirmed@example.org',
          language: 'fr',
        }),
      );
    });

    it('the deprecated GET route gives the same neutral answer', async () => {
      const unknown = await http()
        .get('/link-user-group/resend-confirmation-link/ghost@example.org/en')
        .expect(200);
      const confirmed = await saveUser('done@example.org', 'an old password', {
        termsValidatedAt: new Date(),
      });
      const known = await http()
        .get(`/link-user-group/resend-confirmation-link/${confirmed.mail}/en`)
        .expect(200);

      expect(unknown.body).toEqual(NEUTRAL_EMAIL_ANSWER);
      expect(known.body).toEqual(unknown.body);
      await flush();
      expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
    });

    it('refuses a body without email (400)', async () => {
      await http()
        .post('/link-user-group/resend-confirmation-link')
        .send({ language: 'en' })
        .expect(400);
    });
  });

  describe('sign-up and admin creation', () => {
    const signUp = (body: object, token?: string) => {
      const req = http().post('/link-user-group/user');
      if (token) req.set('Authorization', `Bearer ${token}`);
      return req.send(body);
    };

    it.each([
      ['11 characters', 'short-pass1'],
      ['73 bytes', 'x'.repeat(73)],
      ['the email', 'Policy.Signup@example.org'],
    ])('refuses a password of %s (400)', async (_case, password) => {
      await signUp({
        mail: 'policy.signup@example.org',
        name: 'policy',
        password,
      }).expect(400);
      expect(
        await users().findOneBy({ mail: 'policy.signup@example.org' }),
      ).toBeNull();
    });

    it('accepts a 12-character password and the account can log in', async () => {
      await signUp({
        mail: 'twelve@example.org',
        name: 'twelve',
        password: 'twelve-chars',
      }).expect(201);
      await users().update(
        { mail: 'twelve@example.org' },
        { isEmailConfirmed: true },
      );
      await login('twelve@example.org', 'twelve-chars').expect(200);
    });

    it('applies the same rules when an admin creates the account', async () => {
      const admin = await saveUser('root@example.org', 'an old password', {
        _isAdmin: true,
      });
      await signUp(
        { mail: 'created@example.org', name: 'created', password: 'short' },
        tokenFor(admin),
      ).expect(400);
      await signUp(
        {
          mail: 'created@example.org',
          name: 'created',
          password: 'a long enough password',
        },
        tokenFor(admin),
      ).expect(201);
    });
  });

  describe('PATCH /users/update (password change)', () => {
    let owner: User;

    beforeAll(async () => {
      owner = await saveUser('owner@example.org', 'the old password');
    });

    it('needs a token (401)', async () => {
      await http()
        .patch('/users/update')
        .send({
          oldPassword: 'the old password',
          newPassword: 'a brand new password',
          confirmPassword: 'a brand new password',
        })
        .expect(401);
    });

    it.each([
      ['too short', 'short'],
      ['over 72 bytes', 'y'.repeat(73)],
      ['equal to the email', 'owner@example.org'],
    ])('refuses a new password %s (400)', async (_case, newPassword) => {
      await http()
        .patch('/users/update')
        .set('Authorization', `Bearer ${tokenFor(owner)}`)
        .send({
          oldPassword: 'the old password',
          newPassword,
          confirmPassword: newPassword,
        })
        .expect(400);
      await login('owner@example.org', 'the old password').expect(200);
    });

    it('accepts a valid new password', async () => {
      await http()
        .patch('/users/update')
        .set('Authorization', `Bearer ${tokenFor(owner)}`)
        .send({
          oldPassword: 'the old password',
          newPassword: 'a brand new password',
          confirmPassword: 'a brand new password',
        })
        .expect(200);
      await login('owner@example.org', 'a brand new password').expect(200);
    });
  });

  describe('POST /auth/reset-password', () => {
    const resetTokenFor = async (user: User) => {
      const token = jwt.sign(
        { mail: user.mail, name: user.name },
        { secret: MAIL_SECRET, expiresIn: '900s' },
      );
      await users().update(user.id, { resetToken: token });
      return token;
    };

    it.each([
      ['too short', 'short'],
      ['over 72 bytes', 'z'.repeat(73)],
      ['equal to the email', 'reset@example.org'],
    ])('refuses a new password %s (400)', async (_case, password) => {
      const user = await saveUser('reset@example.org', 'the old password');
      const token = await resetTokenFor(user);
      await http()
        .post('/auth/reset-password')
        .send({ token, password })
        .expect(400);
      await login('reset@example.org', 'the old password').expect(200);
      await users().delete(user.id);
    });

    it('accepts a valid new password', async () => {
      const user = await saveUser('reset2@example.org', 'the old password');
      const token = await resetTokenFor(user);
      await http()
        .post('/auth/reset-password')
        .send({ token, password: 'a fresh password' })
        .expect(200);
      await login('reset2@example.org', 'a fresh password').expect(200);
    });
  });

  describe('POST /auth/login', () => {
    it('still logs in an existing account whose password predates the policy', async () => {
      await saveUser('legacy@example.org', 'eight-ch');
      await login('legacy@example.org', 'eight-ch').expect(200);
    });

    it('answers the same 401 for an unknown email and a wrong password', async () => {
      await saveUser('real@example.org', 'the right password');
      const unknown = await login('ghost@example.org', 'whatever').expect(401);
      const wrong = await login('real@example.org', 'whatever').expect(401);
      expect(unknown.body).toEqual(wrong.body);
    });
  });
});
