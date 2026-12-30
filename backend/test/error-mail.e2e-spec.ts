import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import {
  Body,
  Controller,
  INestApplication,
  InternalServerErrorException,
  Post,
  Query,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { MailTransportService } from '../src/utils/email/mail-transport.service';
import request from 'supertest';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { ErrorNotificationThrottle } from '../src/utils/ErrorFilters/error-notification.utils';
import { ImpersonationService } from '../src/impersonation/impersonation.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { InternalServerErrorFilter } from '../src/utils/ErrorFilters/InternalServerErrorExceptionFilter';
import { SubscriptionCheckService } from '../src/subscription-check/subscription-check.service';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Error notification mails over HTTP, without a database: the auth routes,
 * the global 500 filter and the e-mail service are real; the user store and
 * the SMTP transport are faked.
 */
@Controller('boom')
class BoomController {
  @Post()
  boom(@Query('kind') kind: string, @Body() body: unknown): never {
    throw new InternalServerErrorException(
      `failed on ${kind} with ${typeof body}`,
    );
  }
}

describe('error notification mails (e2e)', () => {
  const SECRET = 'e2e-mail-secret';
  let app: INestApplication;
  let jwt: JwtService;
  const mailer = { sendMail: jest.fn() };
  const users = {
    findOneByMail: jest.fn(),
    findOneByMailWithSecrets: jest.fn(),
    findOne: jest.fn(),
    updateUser: jest.fn(),
    recordLogin: jest.fn(),
  };

  const http = () => request(app.getHttpServer());
  const mailed = () =>
    mailer.sendMail.mock.calls.map(([mail]) => JSON.stringify(mail));

  beforeAll(async () => {
    process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET = SECRET;
    process.env.SMTP_DOMAIN = 'smtp.example.test';
    process.env.ADMIN_MAIL = 'admin@example.test';
    process.env.ERROR_MAIL_DEDUP_MINUTES = '15';
    process.env.ERROR_MAIL_MAX_PER_HOUR = '5';
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);

    const moduleRef = await Test.createTestingModule({
      imports: [noPlansModule, JwtModule.register({})],
      controllers: [AuthController, BoomController],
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
        EmailServerService,
        { provide: MailTransportService, useValue: mailer },
        { provide: UsersService, useValue: users },
        { provide: ImpersonationService, useValue: {} },
        { provide: LinkUserGroupService, useValue: {} },
        { provide: SettingsService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalFilters(
      new InternalServerErrorFilter(
        app.get(EmailServerService),
        app.get(UsersService),
      ),
    );
    await app.init();
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    mailer.sendMail.mockReset().mockResolvedValue(undefined);
    users.findOneByMailWithSecrets.mockReset();
    users.findOneByMail.mockReset();
    users.updateUser.mockReset();
  });

  const resetToken = (mail: string) =>
    jwt.sign({ mail, name: 'U' }, { secret: SECRET, expiresIn: '900s' });

  describe('POST /auth/reset-password', () => {
    const password = 'my-new-secret-password';

    it('answers 400 for a forged token and mails nothing', async () => {
      await http()
        .post('/auth/reset-password')
        .send({ token: 'forged', password })
        .expect(400);
      expect(mailer.sendMail).not.toHaveBeenCalled();
    });

    it('answers 400 for an unknown user, a replaced token or a short password', async () => {
      const token = resetToken('a@b.c');

      users.findOneByMailWithSecrets.mockResolvedValue(null);
      await http()
        .post('/auth/reset-password')
        .send({ token, password })
        .expect(400);

      users.findOneByMailWithSecrets.mockResolvedValue({
        id: 1,
        resetToken: 'newer',
      });
      await http()
        .post('/auth/reset-password')
        .send({ token, password })
        .expect(400);

      await http()
        .post('/auth/reset-password')
        .send({ token, password: 'short' })
        .expect(400);

      await http().post('/auth/reset-password').send({}).expect(400);

      expect(users.updateUser).not.toHaveBeenCalled();
      expect(mailer.sendMail).not.toHaveBeenCalled();
    });

    it('answers 200 for the rightful token', async () => {
      const token = resetToken('a@b.c');
      users.findOneByMailWithSecrets.mockResolvedValue({
        id: 1,
        resetToken: token,
      });
      await http()
        .post('/auth/reset-password')
        .send({ token, password })
        .expect(200);
      expect(users.updateUser).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ resetToken: null }),
      );
    });

    it('mails a redacted body when the reset really fails with a 500', async () => {
      const token = resetToken('a@b.c');
      users.findOneByMailWithSecrets.mockRejectedValue(new Error('db down'));
      await http()
        .post('/auth/reset-password?token=in-query')
        .set('Authorization', 'Bearer header-secret')
        .set('Cookie', 'session=cookie-secret')
        .send({ token, password, nested: { newPassword: 'nested-secret' } })
        .expect(500);

      await new Promise((resolve) => setImmediate(resolve));
      expect(mailer.sendMail).toHaveBeenCalledTimes(1);
      const [mail] = mailed();
      for (const secret of [
        password,
        token,
        'in-query',
        'header-secret',
        'cookie-secret',
        'nested-secret',
      ]) {
        expect(mail).not.toContain(secret);
      }
      expect(mail).toContain('[REDACTED]');
    });
  });

  describe('flooding and mail failures', () => {
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    it('still answers 500 when the mail transport fails', async () => {
      mailer.sendMail.mockRejectedValue(new Error('SMTP down'));
      await http().post('/boom?kind=transport').send({ a: 1 }).expect(500);
      await flush();
    });

    it('mails a burst of identical errors once', async () => {
      for (let i = 0; i < 30; i++) {
        await http().post('/boom?kind=burst').send({ i }).expect(500);
      }
      await flush();
      expect(mailer.sendMail).toHaveBeenCalledTimes(1);
    });

    it('caps the number of mails per hour across different errors', async () => {
      // A fresh limiter, so earlier tests don't change the count.
      (app.get(EmailServerService) as any).errorMailThrottle =
        new ErrorNotificationThrottle({
          dedupWindowMs: 15 * 60 * 1000,
          maxPerHour: 5,
        });
      for (let i = 0; i < 26; i++) {
        const kind = `other-${String.fromCharCode(97 + i)}`;
        await http().post(`/boom?kind=${kind}`).send({}).expect(500);
      }
      await flush();
      // 26 different errors, at most 5 mails an hour: exactly 5.
      expect(mailer.sendMail).toHaveBeenCalledTimes(5);
    });
  });
});
