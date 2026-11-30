import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { UsersService } from '../BaseEntities/users/users.service';
import { JwtService } from '@nestjs/jwt';
import { EmailServerService } from '../utils/email/email.service';
import { ImpersonationService } from '../impersonation/impersonation.service';
import { LinkUserGroupService } from '../LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';
import { Issuer } from 'openid-client';
import * as bcryptModule from 'bcrypt';

jest.mock('openid-client', () => ({ Issuer: { discover: jest.fn() } }));

describe('AuthService', () => {
  let service: AuthService;
  let settings: Record<string, string | undefined>;

  // simple Jest mocks for all deps
  const usersServiceMock = {
    findOneByMail: jest.fn(),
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

      usersServiceMock.findOneByMail.mockResolvedValue(mockUser);
      usersServiceMock.updateUser.mockResolvedValue(undefined);
      jwtServiceMock.signAsync.mockResolvedValue('mock-jwt-token');

      const result = await service.signIn(
        'test@example.com',
        'password123',
        undefined,
      );

      expect(result).toEqual({ access_token: 'mock-jwt-token' });
      expect(usersServiceMock.findOneByMail).toHaveBeenCalledWith(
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
      usersServiceMock.findOneByMail.mockResolvedValue(null);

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

      usersServiceMock.findOneByMail.mockResolvedValue(mockUser);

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
      expect(usersServiceMock.findOneByMail).not.toHaveBeenCalled();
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
      usersServiceMock.findOneByMail.mockResolvedValue({ ...user });
      jwtServiceMock.signAsync.mockResolvedValue('jwt');
    });

    it.each([[''], [undefined]])(
      'refuses an empty password (%p) without looking up the account',
      async (password) => {
        await expect(
          service.signIn('test@example.com', password, undefined),
        ).rejects.toBeInstanceOf(UnauthorizedException);
        expect(usersServiceMock.findOneByMail).not.toHaveBeenCalled();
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
      usersServiceMock.findOneByMail.mockResolvedValue({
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

  describe('exchangeOidcCode', () => {
    const REDIRECT = 'https://mmu.example.org/auth/openId-callback';
    const previousEnv = { ...process.env };
    const callback = jest.fn();
    const userinfo = jest.fn();
    const claims = jest.fn();

    beforeEach(() => {
      process.env.OIDC_ISSUER = 'https://idp.example.org/realms/mmu';
      process.env.OIDC_CLIENT_ID = 'mmu';
      process.env.OIDC_CLIENT_SECRET = 'secret';
      process.env.FRONTEND_URL = 'https://mmu.example.org';
      delete process.env.OIDC_REDIRECT_URI;
      delete process.env.OIDC_ALLOWED_REDIRECT_URIS;
      callback.mockReset().mockResolvedValue({
        access_token: 'at',
        id_token: 'idt',
        claims,
      });
      claims.mockReset().mockReturnValue({});
      userinfo.mockReset().mockResolvedValue({
        sub: 'abc',
        email: 'oidc@example.org',
        email_verified: true,
        name: 'Oidc User',
      });
      (Issuer.discover as jest.Mock).mockResolvedValue({
        Client: jest.fn().mockImplementation(() => ({ callback, userinfo })),
      });
      jwtServiceMock.sign.mockReturnValue('mmu-jwt');
      emailServiceMock.sendInternalServerErrorNotification.mockResolvedValue(
        undefined,
      );
    });

    afterAll(() => {
      process.env = previousEnv;
    });

    it('returns a token and creates the account on first login', async () => {
      usersServiceMock.findOneByMail.mockResolvedValue(null);
      linkUserGroupServiceMock.createUser.mockResolvedValue({
        id: 7,
        mail: 'oidc@example.org',
        name: 'Oidc User',
        isEmailConfirmed: true,
      });
      await expect(service.exchangeOidcCode('code', REDIRECT)).resolves.toBe(
        'mmu-jwt',
      );
      expect(callback).toHaveBeenCalledWith(REDIRECT, expect.anything());
      expect(linkUserGroupServiceMock.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          mail: 'oidc@example.org',
          oidcCreation: true,
        }),
      );
    });

    it.each([
      [
        'OPENID_CONNECTION is false',
        () => (settings.OPENID_CONNECTION = 'false'),
      ],
      ['OPENID_CONNECTION is unset', () => delete settings.OPENID_CONNECTION],
      ['OIDC_ISSUER is unset', () => delete process.env.OIDC_ISSUER],
    ])('answers 404 when %s', async (_label, disable) => {
      disable();
      await expect(
        service.exchangeOidcCode('code', REDIRECT),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(Issuer.discover).not.toHaveBeenCalled();
    });

    it.each([
      ['https://evil.example.org/auth/openId-callback'],
      ['https://mmu.example.org/auth/openId-callback/'],
      ['https://mmu.example.org/other'],
      [undefined],
    ])('refuses redirectUri %p with 400', async (uri) => {
      await expect(
        service.exchangeOidcCode('code', uri),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(Issuer.discover).not.toHaveBeenCalled();
    });

    it('accepts OIDC_REDIRECT_URI and OIDC_ALLOWED_REDIRECT_URIS', async () => {
      process.env.OIDC_REDIRECT_URI = 'https://a.example.org/cb';
      process.env.OIDC_ALLOWED_REDIRECT_URIS =
        'https://b.example.org/cb, https://c.example.org/cb';
      usersServiceMock.findOneByMail.mockResolvedValue({
        id: 1,
        mail: 'oidc@example.org',
      });
      for (const uri of [
        'https://a.example.org/cb',
        'https://b.example.org/cb',
        'https://c.example.org/cb',
      ]) {
        await expect(service.exchangeOidcCode('code', uri)).resolves.toBe(
          'mmu-jwt',
        );
      }
    });

    it('answers 401, not a 200 without token, when the provider refuses the code', async () => {
      callback.mockRejectedValue(new Error('invalid_grant'));
      await expect(
        service.exchangeOidcCode('code', REDIRECT),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('answers 401 when discovery fails', async () => {
      (Issuer.discover as jest.Mock).mockRejectedValue(new Error('down'));
      await expect(
        service.exchangeOidcCode('code', REDIRECT),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(
        emailServiceMock.sendInternalServerErrorNotification,
      ).toHaveBeenCalled();
    });

    it('answers 401 when the provider sends no email', async () => {
      userinfo.mockResolvedValue({ sub: 'abc' });
      await expect(
        service.exchangeOidcCode('code', REDIRECT),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    describe('existing password account', () => {
      beforeEach(() => {
        usersServiceMock.findOneByMail.mockResolvedValue({
          id: 3,
          mail: 'oidc@example.org',
          password: bcryptModule.hashSync('local-password', 4),
        });
      });

      it('logs in when the provider says the email is verified', async () => {
        await expect(service.exchangeOidcCode('code', REDIRECT)).resolves.toBe(
          'mmu-jwt',
        );
        expect(linkUserGroupServiceMock.createUser).not.toHaveBeenCalled();
      });

      it('uses email_verified from the ID token when userinfo lacks it', async () => {
        userinfo.mockResolvedValue({ sub: 'abc', email: 'oidc@example.org' });
        claims.mockReturnValue({ email_verified: true });
        await expect(service.exchangeOidcCode('code', REDIRECT)).resolves.toBe(
          'mmu-jwt',
        );
      });

      it.each([[false], [undefined], ['true']])(
        'refuses with 403 when email_verified is %p',
        async (emailVerified) => {
          userinfo.mockResolvedValue({
            sub: 'abc',
            email: 'oidc@example.org',
            email_verified: emailVerified,
          });
          await expect(
            service.exchangeOidcCode('code', REDIRECT),
          ).rejects.toBeInstanceOf(ForbiddenException);
          expect(jwtServiceMock.sign).not.toHaveBeenCalled();
        },
      );
    });

    it('lets an account created by OIDC log in again without email_verified', async () => {
      usersServiceMock.findOneByMail.mockResolvedValue({
        id: 4,
        mail: 'oidc@example.org',
        password: bcryptModule.hashSync('', 4),
      });
      userinfo.mockResolvedValue({ sub: 'abc', email: 'oidc@example.org' });
      await expect(service.exchangeOidcCode('code', REDIRECT)).resolves.toBe(
        'mmu-jwt',
      );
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
      expect(usersServiceMock.findOneByMail).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    const mail = 'reset.me@example.org';

    beforeEach(() => {
      jwtServiceMock.verify.mockReturnValue({ mail, name: 'reset' });
      usersServiceMock.findOneByMail.mockResolvedValue({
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

    it('answers 401, not 500, to a token that is not the current one', async () => {
      await expect(
        service.resetPassword('other-token', 'a long new password'),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('signIn timing', () => {
    it('still runs a bcrypt comparison when the email is unknown', async () => {
      usersServiceMock.findOneByMail.mockResolvedValue(null);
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
});
