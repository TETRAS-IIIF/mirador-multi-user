import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { UsersService } from '../BaseEntities/users/users.service';
import { JwtService } from '@nestjs/jwt';
import { EmailServerService } from '../utils/email/email.service';
import { ImpersonationService } from '../impersonation/impersonation.service';
import { LinkUserGroupService } from '../LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';
import { Issuer } from 'openid-client';

describe('AuthService', () => {
  let service: AuthService;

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
    validateToken: jest.fn(),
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
        tv: 0,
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

    it('should handle impersonation token', async () => {
      const mockImpersonation = {
        user: {
          mail: 'impersonated@example.com',
        },
      };

      const mockUser = {
        id: '2',
        mail: 'impersonated@example.com',
        name: 'Impersonated User',
        isEmailConfirmed: true,
        termsValidatedAt: new Date(),
      };

      impersonationServiceMock.validateToken.mockResolvedValue(
        mockImpersonation,
      );
      usersServiceMock.findOneByMail.mockResolvedValue(mockUser);
      jwtServiceMock.signAsync.mockResolvedValue('impersonation-jwt-token');

      const result = await service.signIn('', '', 'impersonation-token');

      expect(result).toEqual({ access_token: 'impersonation-jwt-token' });
      expect(impersonationServiceMock.validateToken).toHaveBeenCalledWith(
        'impersonation-token',
      );
      expect(usersServiceMock.findOneByMail).toHaveBeenCalledWith(
        'impersonated@example.com',
      );
    });
  });

  describe('forgotPassword', () => {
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

      await service.forgotPassword('test@example.com');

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

    it('should throw NotFoundException if user is not found', async () => {
      usersServiceMock.findOneByMail.mockResolvedValue(null);

      await expect(
        service.forgotPassword('nonexistent@example.com'),
      ).rejects.toThrow('No user found for email: nonexistent@example.com');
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
          tv: 0,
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
          tv: 0,
        });
      });
    });
  });
});
