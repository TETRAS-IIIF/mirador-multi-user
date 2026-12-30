import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { LinkUserGroupController } from '../src/LinkModules/link-user-group/link-user-group.controller';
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
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Public sign-up (`POST /link-user-group/user`) against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- sign-up
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Mail sending, metadata formats and settings are
 * mocked; controller, user services and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('sign-up (e2e, real DB)', () => {
  const SECRET = 'e2e-sign-up-secret';

  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;
  let settings: Record<string, string | undefined>;
  const previousSmtp = process.env.SMTP_DOMAIN;

  const email = {
    sendConfirmationEmail: jest.fn(),
    sendMail: jest.fn(),
  };

  const http = () => request(app.getHttpServer());
  const signUp = (body: object, token?: string) => {
    const req = http().post('/link-user-group/user');
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req.send(body);
  };
  // Secret columns are not selected by default: ask for them here.
  const userByMail = (mail: string) =>
    db
      .getRepository(User)
      .createQueryBuilder('user')
      .addSelect(['user.password', 'user.resetToken'])
      .where({ mail })
      .getOne();
  const tokenFor = (user: User) =>
    jwt.sign(
      { sub: user.id, isEmailConfirmed: user.isEmailConfirmed },
      { secret: SECRET },
    );
  let counter = 0;
  const newBody = () => {
    counter += 1;
    return {
      mail: `user${counter}@example.org`,
      name: `user${counter}`,
      password: 'correct-horse-battery',
      preferredLanguage: 'fr',
    };
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    process.env.SMTP_DOMAIN = 'smtp.example.org';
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
          entities: [path.join(__dirname, '../src/**/*.entity.ts')],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([User, UserGroup, LinkUserGroup]),
      ],
      controllers: [LinkUserGroupController],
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
              (await db.getRepository(User).findOneBy({ id }))?._isAdmin,
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    process.env.SMTP_DOMAIN = previousSmtp;
    await app?.close();
  });

  beforeEach(() => {
    settings = {
      [SettingKeys.ALLOW_NEW_USER]: 'true',
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
    process.env.SMTP_DOMAIN = 'smtp.example.org';
    email.sendConfirmationEmail.mockClear();
    email.sendMail.mockClear();
  });

  it('creates an unconfirmed account and sends the confirmation email', async () => {
    const body = newBody();
    await signUp(body).expect(201);

    const user = await userByMail(body.mail);
    expect(user).toBeTruthy();
    expect(user.isEmailConfirmed).toBe(false);
    expect(user._isAdmin).toBe(false);
    expect(user.preferredLanguage).toBe('fr');
    expect(user.password).toBeTruthy();
    expect(user.password).not.toBe(body.password);
    expect(email.sendConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: body.mail, language: 'fr' }),
    );
    // The personal group exists: the account is usable once confirmed.
    const links = await db
      .getRepository(LinkUserGroup)
      .find({ where: { user: { id: user.id } } });
    expect(links).toHaveLength(1);
  });

  it('ignores isEmailConfirmed, oidcCreation and other server-set fields', async () => {
    const body = newBody();
    await signUp({
      ...body,
      isEmailConfirmed: true,
      oidcCreation: true,
      _isAdmin: true,
      termsValidatedAt: '2024-01-01T00:00:00.000Z',
      loginCounter: 42,
      resetToken: 'chosen-token',
      createdAt: '2000-01-01T00:00:00.000Z',
    }).expect(201);

    const user = await userByMail(body.mail);
    expect(user.isEmailConfirmed).toBe(false);
    expect(user._isAdmin).toBe(false);
    expect(user.termsValidatedAt).toBeNull();
    expect(user.loginCounter).toBe(0);
    expect(user.resetToken).toBeNull();
    expect(user.createdAt.getFullYear()).toBeGreaterThan(2000);
    // oidcCreation no longer skips the confirmation email.
    expect(email.sendConfirmationEmail).toHaveBeenCalledTimes(1);
  });

  it('still confirms accounts at once when no SMTP server is configured', async () => {
    delete process.env.SMTP_DOMAIN;
    const body = newBody();
    await signUp(body).expect(201);
    expect((await userByMail(body.mail)).isEmailConfirmed).toBe(true);
    expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
  });

  it.each([
    [SettingKeys.ALLOW_NEW_USER, 'false'],
    [SettingKeys.CLASSIC_AUTHENTICATION, 'false'],
    [SettingKeys.ALLOW_NEW_USER, undefined],
  ])('refuses sign-up when %s is %s', async (key, value) => {
    settings[key] = value;
    const body = newBody();
    await signUp(body).expect(403);
    expect(await userByMail(body.mail)).toBeFalsy();
    expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
  });

  it('lets an admin create an account when sign-up is disabled', async () => {
    const admin = await db.getRepository(User).save({
      mail: 'admin@example.org',
      name: 'admin',
      password: 'x',
      _isAdmin: true,
      isEmailConfirmed: true,
    });
    settings[SettingKeys.ALLOW_NEW_USER] = 'false';
    const body = newBody();
    await signUp(body, tokenFor(admin)).expect(201);
    const user = await userByMail(body.mail);
    expect(user.isEmailConfirmed).toBe(false);
    expect(email.sendConfirmationEmail).toHaveBeenCalledTimes(1);
  });

  it('refuses a non-admin or a forged token when sign-up is disabled', async () => {
    const plain = await db.getRepository(User).save({
      mail: 'plain@example.org',
      name: 'plain',
      password: 'x',
      isEmailConfirmed: true,
    });
    settings[SettingKeys.ALLOW_NEW_USER] = 'false';
    await signUp(newBody(), tokenFor(plain)).expect(403);
    const forged = jwt.sign(
      { sub: 1, isEmailConfirmed: true },
      { secret: 'not-the-secret' },
    );
    await signUp(newBody(), forged).expect(403);
  });

  it('rejects a body without the required fields', async () => {
    await signUp({ mail: 'not-an-email', name: 'x', password: 'y' }).expect(
      400,
    );
  });
});
