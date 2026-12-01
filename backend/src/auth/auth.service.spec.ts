import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { UsersService } from '../BaseEntities/users/users.service';
import { JwtService } from '@nestjs/jwt';
import { EmailServerService } from '../utils/email/email.service';
import { ImpersonationService } from '../impersonation/impersonation.service';
import { LinkUserGroupService } from '../LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';
import { Issuer } from 'openid-client';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';
import * as bcryptModule from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let settings: Record<string, string | undefined>;

  // simple Jest mocks for all deps
  const usersServiceMock = {
    findOneByMail: jest.fn(),
    findOneByMailWithSecrets: jest.fn(),
    findOne: jest.fn(),
    updateUser: jest.fn(),
  } as any;

  const jwtServiceMock = {
    signAsync: jest.fn(),
    sign: jest.fn(),
    verify: jest.fn(),
  } as any;

  const emailServiceMock = {
    sendResetPasswordLink: jest.fn(),
    sendInternalServerErrorNotification: jest.fn(),
  } as any;

  const impersonationServiceMock = {
    impersonateUserData: jest.fn(),
  } as any;

  const linkUserGroupServiceMock = {
    createUser: jest.fn(),
    sendConfirmationLink: jest.fn(),
    findUserPersonalGroup: jest.fn(),
  } as any;

  const settingsServiceMock = {
    get: jest.fn(),
    set: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
  } as any;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersServiceMock },
        { provide: JwtService, useValue: jwtServiceMock },
        { provide: EmailServerService, useValue: emailServiceMock },
        { provide: ImpersonationService, useValue: impersonationServiceMock },
        { provide: LinkUserGroupService, useValue: linkUserGroupServiceMock },
        { provide: SettingsService, useValue: settingsServiceMock },
        SubscriptionCheckService,
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);

    jest.clearAllMocks();
    jest.restoreAllMocks();
    settings = {
      [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
      [SettingKeys.OPENID_CONNECTION]: 'true',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
    settingsServiceMock.get.mockImplementation(
      async (key: string) => settings[key] ?? null,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('signIn', () => {
    it('should return an access token for valid credentials', async () => {
      const mockUser = {
        id: '1',
        mail: 'test@example.com',
        name: 'Test User',
        password: '$2b$10$somehashedpassword',
        isEmailConfirmed: true,
        termsValidatedAt: new Date(),
        loginCounter: 5,
      };

      // eslint-disable-next-line @typescript-eslint/no-require-imports -- spy on the module object the service uses
      const bcrypt = require('bcrypt');
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(true);

      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue(mockUser);
      usersServiceMock.updateUser.mockResolvedValue(undefined);
      jwtServiceMock.signAsync.mockResolvedValue('mock-jwt-token');

      const result = await service.signIn(
        'test@example.com',
        'password123',
        undefined,
      );

      expect(result).toEqual({ access_token: 'mock-jwt-token' });
      expect(usersServiceMock.findOneByMailWithSecrets).toHaveBeenCalledWith(
        'test@example.com',
      );
      expect(usersServiceMock.updateUser).toHaveBeenCalledWith('1', {
        lastConnectedAt: expect.any(Date),
        loginCounter: 6,
      });
      expect(jwtServiceMock.signAsync).toHaveBeenCalledWith({
        sub: '1',
        user: 'Test User',
        isEmailConfirmed: true,
        termsValidatedAt: mockUser.termsValidatedAt,
      });
    });

    it('should throw UnauthorizedException if user is not found', async () => {
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue(null);

      await expect(
        service.signIn('nonexistent@example.com', 'password123', undefined),
      ).rejects.toThrow('Unauthorized');
    });

    it('should throw UnauthorizedException if password does not match', async () => {
      const mockUser = {
        id: '1',
        mail: 'test@example.com',
        password: '$2b$10$somehashedpassword',
      };

      // eslint-disable-next-line @typescript-eslint/no-require-imports -- spy on the module object the service uses
      const bcrypt = require('bcrypt');
      jest.spyOn(bcrypt, 'compare').mockResolvedValue(false);

      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue(mockUser);

      await expect(
        service.signIn('test@example.com', 'wrongpassword', undefined),
      ).rejects.toThrow('Unauthorized');
    });

    it('exchanges an impersonation token through the single-use impersonation flow', async () => {
      impersonationServiceMock.impersonateUserData.mockResolvedValue({
        access_token: 'impersonation-jwt-token',
      });

      const result = await service.signIn('', '', 'impersonation-token');

      expect(result).toEqual({ access_token: 'impersonation-jwt-token' });
      expect(impersonationServiceMock.impersonateUserData).toHaveBeenCalledWith(
        { token: 'impersonation-token' },
      );
      expect(usersServiceMock.findOneByMailWithSecrets).not.toHaveBeenCalled();
    });

    it('passes on the 401 of a used or invalid impersonation token', async () => {
      impersonationServiceMock.impersonateUserData.mockRejectedValue(
        new UnauthorizedException(),
      );

      await expect(service.signIn('', '', 'used-token')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });

  describe('signIn: password rules', () => {
    const user = {
      id: 1,
      mail: 'test@example.com',
      name: 'Test User',
      password: 'hash',
      _isAdmin: false,
      loginCounter: 0,
    };

    beforeEach(() => {
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue({ ...user });
      jwtServiceMock.signAsync.mockResolvedValue('jwt');
    });

    it.each([[''], [undefined]])(
      'refuses an empty password (%p) without looking up the account',
      async (password) => {
        await expect(
          service.signIn('test@example.com', password, undefined),
        ).rejects.toBeInstanceOf(UnauthorizedException);
        expect(
          usersServiceMock.findOneByMailWithSecrets,
        ).not.toHaveBeenCalled();
      },
    );

    it('refuses password login with 403 when CLASSIC_AUTHENTICATION is off', async () => {
      jest.spyOn(bcryptModule, 'compare').mockResolvedValue(true as never);
      settings[SettingKeys.CLASSIC_AUTHENTICATION] = 'false';
      await expect(
        service.signIn('test@example.com', 'secret123', undefined),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(jwtServiceMock.signAsync).not.toHaveBeenCalled();
    });

    it('still lets an admin log in with a password when CLASSIC_AUTHENTICATION is off', async () => {
      jest.spyOn(bcryptModule, 'compare').mockResolvedValue(true as never);
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue({
        ...user,
        _isAdmin: true,
      });
      settings[SettingKeys.CLASSIC_AUTHENTICATION] = 'false';
      await expect(
        service.signIn('test@example.com', 'secret123', undefined),
      ).resolves.toEqual({ access_token: 'jwt' });
    });

    it('checks the password before revealing that password login is off', async () => {
      jest.spyOn(bcryptModule, 'compare').mockResolvedValue(false as never);
      settings[SettingKeys.CLASSIC_AUTHENTICATION] = 'false';
      await expect(
        service.signIn('test@example.com', 'wrong', undefined),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('keeps impersonation login working when CLASSIC_AUTHENTICATION is off', async () => {
      settings[SettingKeys.CLASSIC_AUTHENTICATION] = 'false';
      impersonationServiceMock.impersonateUserData.mockResolvedValue({
        access_token: 'jwt',
      });
      await expect(service.signIn('', '', 'token')).resolves.toEqual({
        access_token: 'jwt',
      });
    });
  });

  describe('forgotPassword', () => {
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    it('should send reset password email for valid user', async () => {
      const mockUser = {
        id: '1',
        mail: 'test@example.com',
        name: 'Test User',
      };

      usersServiceMock.findOneByMail.mockResolvedValue(mockUser);
      jwtServiceMock.sign.mockReturnValue('reset-token');
      usersServiceMock.updateUser.mockResolvedValue(undefined);
      emailServiceMock.sendResetPasswordLink.mockResolvedValue(undefined);

      expect(service.forgotPassword('test@example.com')).toBeUndefined();
      await flush();

      expect(usersServiceMock.findOneByMail).toHaveBeenCalledWith(
        'test@example.com',
      );
      expect(jwtServiceMock.sign).toHaveBeenCalledWith(
        { mail: mockUser.mail, name: mockUser.name },
        expect.objectContaining({
          secret: process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET,
          expiresIn: '900s',
        }),
      );
      expect(usersServiceMock.updateUser).toHaveBeenCalledWith('1', {
        resetToken: 'reset-token',
      });
      expect(emailServiceMock.sendResetPasswordLink).toHaveBeenCalled();
    });

    it('does nothing, and throws nothing, when no user has the email', async () => {
      usersServiceMock.findOneByMail.mockResolvedValue(null);

      expect(() =>
        service.forgotPassword('nonexistent@example.com'),
      ).not.toThrow();
      await flush();

      expect(usersServiceMock.updateUser).not.toHaveBeenCalled();
      expect(emailServiceMock.sendResetPasswordLink).not.toHaveBeenCalled();
    });

    it('swallows a mail failure instead of revealing the account', async () => {
      usersServiceMock.findOneByMail.mockResolvedValue({
        id: 1,
        mail: 'a@b.c',
        name: 'a',
      });
      jwtServiceMock.sign.mockReturnValue('reset-token');
      emailServiceMock.sendResetPasswordLink.mockRejectedValue(
        new Error('SMTP down'),
      );

      expect(() => service.forgotPassword('a@b.c')).not.toThrow();
      await flush();
      expect(emailServiceMock.sendResetPasswordLink).toHaveBeenCalled();
    });

    it('ignores a missing email', async () => {
      service.forgotPassword(undefined);
      await flush();
      expect(usersServiceMock.findOneByMailWithSecrets).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    const mail = 'reset.me@example.org';

    beforeEach(() => {
      jwtServiceMock.verify.mockReturnValue({ mail, name: 'reset' });
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue({
        id: 7,
        mail,
        resetToken: 'the-token',
      });
    });

    it('sets a valid new password', async () => {
      await service.resetPassword('the-token', 'a long new password');
      expect(usersServiceMock.updateUser).toHaveBeenCalledWith(7, {
        password: expect.stringMatching(/^\$2[aby]\$/),
        resetToken: null,
      });
    });

    it.each([
      ['too short', 'short-pass'],
      ['too long', 'x'.repeat(73)],
      ['equal to the email', mail],
    ])('refuses a password %s with 400', async (_case, password) => {
      await expect(
        service.resetPassword('the-token', password),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(usersServiceMock.updateUser).not.toHaveBeenCalled();
    });

    it('answers 400, not 500, to a token that is not the current one', async () => {
      await expect(
        service.resetPassword('other-token', 'a long new password'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('signIn timing', () => {
    it('still runs a bcrypt comparison when the email is unknown', async () => {
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue(null);
      const compare = jest.spyOn(bcryptModule, 'compare');

      await expect(
        service.signIn('ghost@example.org', 'some password', undefined),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(compare).toHaveBeenCalledTimes(1);
      expect(compare).toHaveBeenCalledWith(
        'some password',
        expect.stringMatching(/^\$2[aby]\$10\$/),
      );
    });
  });
  describe('resetPassword', () => {
    const validPassword = 'a-long-enough-password';

    const expectClientError = async (promise: Promise<unknown>) => {
      const error: HttpException = await promise.then(
        () => undefined,
        (e) => e,
      );
      expect(error).toBeInstanceOf(HttpException);
      expect(error).not.toBeInstanceOf(InternalServerErrorException);
      expect(error.getStatus()).toBe(400);
      return error;
    };

    it('updates the password and clears the token when the token is valid', async () => {
      jwtServiceMock.verify.mockReturnValue({ mail: 'a@b.c', name: 'A' });
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue({
        id: 7,
        resetToken: 'tok',
      });

      await service.resetPassword('tok', validPassword);

      expect(usersServiceMock.updateUser).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ resetToken: null }),
      );
    });

    it('answers 400, not 500, for a too short password', async () => {
      await expectClientError(service.resetPassword('tok', 'short'));
      expect(usersServiceMock.updateUser).not.toHaveBeenCalled();
    });

    it('answers 400, not 500, for a missing password or token', async () => {
      await expectClientError(
        service.resetPassword('tok', undefined as unknown as string),
      );
      await expectClientError(
        service.resetPassword(undefined as unknown as string, validPassword),
      );
    });

    it('answers 400, not 500, for a token that does not verify', async () => {
      jwtServiceMock.verify.mockImplementation(() => {
        throw new Error('invalid signature');
      });
      await expectClientError(service.resetPassword('forged', validPassword));
      expect(usersServiceMock.updateUser).not.toHaveBeenCalled();
    });

    it('answers 400, not 500, for an unknown user, without naming the email', async () => {
      jwtServiceMock.verify.mockReturnValue({ mail: 'who@b.c', name: 'W' });
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue(null);

      const error = await expectClientError(
        service.resetPassword('tok', validPassword),
      );
      expect(error).toBeInstanceOf(BadRequestException);
      expect(JSON.stringify(error.getResponse())).not.toContain('who@b.c');
    });

    it('answers 400, not 500, for a token already used or replaced', async () => {
      jwtServiceMock.verify.mockReturnValue({ mail: 'a@b.c', name: 'A' });
      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue({
        id: 7,
        resetToken: 'newer-token',
      });
      await expectClientError(service.resetPassword('tok', validPassword));

      usersServiceMock.findOneByMailWithSecrets.mockResolvedValue({
        id: 7,
        resetToken: null,
      });
      await expectClientError(service.resetPassword('tok', validPassword));
      expect(usersServiceMock.updateUser).not.toHaveBeenCalled();
    });

    it('still answers 500 for an unexpected failure', async () => {
      jwtServiceMock.verify.mockReturnValue({ mail: 'a@b.c', name: 'A' });
      usersServiceMock.findOneByMailWithSecrets.mockRejectedValue(
        new Error('db down'),
      );
      await expect(
        service.resetPassword('tok', validPassword),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });
  });
  describe('subscription check', () => {
    const ENV_KEYS = [
      'SUBSCRIPTION_CHECK_URL',
      'SUBSCRIPTION_CHECK_TOKEN',
      'SUBSCRIPTION_CHECK_FAIL_OPEN',
      'SUBSCRIPTION_PORTAL_URL',
    ];
    const saved: Record<string, string | undefined> = {};
    let fetchMock: jest.SpyInstance;
    const user = {
      id: 7,
      mail: 'member@example.org',
      name: 'Member',
      password: 'hash',
      isEmailConfirmed: true,
      termsValidatedAt: null,
      loginCounter: 0,
      _isAdmin: false,
    };
    const status = (active: boolean) =>
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ active, status: active ? 'active' : 'canceled' }),
      } as Response);

    beforeEach(() => {
      for (const key of ENV_KEYS) {
        saved[key] = process.env[key];
        delete process.env[key];
      }
      process.env.SUBSCRIPTION_CHECK_URL = 'http://auth-app.test';
      process.env.SUBSCRIPTION_CHECK_TOKEN = 'internal-token';
      fetchMock = jest.spyOn(global, 'fetch');
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- spy on the module object the service uses
      jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);
      jwtServiceMock.signAsync.mockResolvedValue('token');
      jwtServiceMock.sign.mockReturnValue('oidc-token');
      settingsServiceMock.get.mockResolvedValue('false');
    });

    afterEach(() => {
      fetchMock.mockRestore();
      for (const key of ENV_KEYS) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    });

    describe('password login', () => {
      it('adds the claims for an active subscriber', async () => {
        usersServiceMock.findOneByMail.mockResolvedValue(user);
        status(true);
        await expect(
          service.signIn(user.mail, 'pw', undefined),
        ).resolves.toEqual({ access_token: 'token' });
        expect(jwtServiceMock.signAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            sub: 7,
            email: user.mail,
            subscriptionCheck: true,
          }),
        );
      });

      it('refuses an inactive subscription with 403', async () => {
        usersServiceMock.findOneByMail.mockResolvedValue(user);
        status(false);
        await expect(
          service.signIn(user.mail, 'pw', undefined),
        ).rejects.toMatchObject({
          status: 403,
          response: expect.objectContaining({ code: 'SUBSCRIPTION_REQUIRED' }),
        });
        expect(usersServiceMock.updateUser).not.toHaveBeenCalled();
        expect(jwtServiceMock.signAsync).not.toHaveBeenCalled();
      });

      it('answers 503 when the check is unavailable (fail closed)', async () => {
        usersServiceMock.findOneByMail.mockResolvedValue(user);
        fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
        await expect(
          service.signIn(user.mail, 'pw', undefined),
        ).rejects.toMatchObject({ status: 503 });
      });

      it('exempts admins', async () => {
        usersServiceMock.findOneByMail.mockResolvedValue({
          ...user,
          _isAdmin: true,
        });
        await service.signIn(user.mail, 'pw', undefined);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(jwtServiceMock.signAsync).toHaveBeenCalledWith(
          expect.not.objectContaining({ subscriptionCheck: true }),
        );
      });

      it('exempts impersonation (started by an admin)', async () => {
        impersonationServiceMock.validateToken.mockResolvedValue({
          user: { mail: user.mail },
        });
        usersServiceMock.findOneByMail.mockResolvedValue(user);
        await service.signIn('', '', 'impersonation-token');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(jwtServiceMock.signAsync).toHaveBeenCalledWith(
          expect.not.objectContaining({ subscriptionCheck: true }),
        );
      });

      it('is not called when the feature is off', async () => {
        delete process.env.SUBSCRIPTION_CHECK_URL;
        usersServiceMock.findOneByMail.mockResolvedValue(user);
        await service.signIn(user.mail, 'pw', undefined);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(jwtServiceMock.signAsync).toHaveBeenCalledWith({
          sub: 7,
          user: 'Member',
          isEmailConfirmed: true,
          termsValidatedAt: null,
        });
      });
    });

    describe('OIDC login', () => {
      beforeEach(() => {
        const client = {
          callback: jest.fn().mockResolvedValue({ access_token: 'kc' }),
          userinfo: jest
            .fn()
            .mockResolvedValue({ email: user.mail, name: 'Member', sub: 'kc' }),
        };
        jest.spyOn(Issuer, 'discover').mockResolvedValue({
          Client: jest.fn(() => client),
        } as any);
      });

      it('issues a token with the claims for an active subscriber', async () => {
        usersServiceMock.findOneByMail.mockResolvedValue(user);
        status(true);
        await expect(
          service.exchangeOidcCode('code', 'http://front/cb'),
        ).resolves.toBe('oidc-token');
        expect(jwtServiceMock.sign).toHaveBeenCalledWith(
          expect.objectContaining({
            email: user.mail,
            subscriptionCheck: true,
          }),
        );
      });

      it('refuses an inactive subscription before creating the account', async () => {
        usersServiceMock.findOneByMail.mockResolvedValue(null);
        status(false);
        await expect(
          service.exchangeOidcCode('code', 'http://front/cb'),
        ).rejects.toMatchObject({ status: 403 });
        expect(linkUserGroupServiceMock.createUser).not.toHaveBeenCalled();
        expect(
          emailServiceMock.sendInternalServerErrorNotification,
        ).not.toHaveBeenCalled();
      });

      it('exempts admins', async () => {
        usersServiceMock.findOneByMail.mockResolvedValue({
          ...user,
          _isAdmin: true,
        });
        await expect(
          service.exchangeOidcCode('code', 'http://front/cb'),
        ).resolves.toBe('oidc-token');
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('is unchanged when the feature is off', async () => {
        delete process.env.SUBSCRIPTION_CHECK_URL;
        usersServiceMock.findOneByMail.mockResolvedValue(user);
        await service.exchangeOidcCode('code', 'http://front/cb');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(jwtServiceMock.sign).toHaveBeenCalledWith({
          sub: 7,
          email: user.mail,
          isEmailConfirmed: true,
          termsValidatedAt: null,
        });
      });
    });
  });
});
