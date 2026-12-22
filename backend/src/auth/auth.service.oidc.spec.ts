import { noPlansModule } from '../plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { calculatePKCECodeChallenge } from 'openid-client';
import { AuthService } from './auth.service';
import { UsersService } from '../BaseEntities/users/users.service';
import { EmailServerService } from '../utils/email/email.service';
import { ImpersonationService } from '../impersonation/impersonation.service';
import { LinkUserGroupService } from '../LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';
import { OidcLoginChecks } from './oidc-login-cookie';
import { FakeOidcProvider } from '../../test/fake-oidc-provider';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';

/**
 * OIDC login of AuthService against a fake provider on 127.0.0.1, with the
 * real openid-client: state, nonce, iss and PKCE checks are the library's.
 */
describe('AuthService (OIDC login)', () => {
  const op = new FakeOidcProvider();
  const previousEnv = { ...process.env };
  const CALLBACK = 'https://mmu.example.org/auth/openId-callback';
  let service: AuthService;
  let settings: Record<string, string | undefined>;
  const users = {
    findOneByMail: jest.fn(),
    recordLogin: jest.fn(),
  };
  const linkUserGroup = { createUser: jest.fn() };
  const jwt = { sign: jest.fn() };
  const subscriptionCheck = { checkLogin: jest.fn() };
  const email = {
    sendMail: jest.fn(),
    sendInternalServerErrorNotification: jest.fn(),
  };

  beforeAll(() => op.start());
  afterAll(async () => {
    process.env = previousEnv;
    await op.stop();
  });

  beforeEach(async () => {
    process.env.OIDC_ISSUER = op.issuer;
    process.env.OIDC_CLIENT_ID = op.clientId;
    process.env.OIDC_CLIENT_SECRET = 'client-secret';
    process.env.FRONTEND_URL = 'https://mmu.example.org';
    delete process.env.OIDC_REDIRECT_URI;
    delete process.env.OIDC_ALLOWED_REDIRECT_URIS;
    op.reset();
    settings = {
      [SettingKeys.OPENID_CONNECTION]: 'true',
      [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
    };
    users.findOneByMail.mockReset().mockResolvedValue(null);
    users.recordLogin.mockReset().mockResolvedValue(undefined);
    linkUserGroup.createUser.mockReset().mockResolvedValue({
      id: 7,
      mail: 'jane@example.org',
      name: 'Jane',
      isEmailConfirmed: true,
    });
    jwt.sign.mockReset().mockReturnValue('mmu-jwt');
    // Subscription check off unless a test says otherwise.
    subscriptionCheck.checkLogin.mockReset().mockResolvedValue({});
    email.sendInternalServerErrorNotification
      .mockReset()
      .mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      imports: [noPlansModule],
      providers: [
        AuthService,
        { provide: UsersService, useValue: users },
        { provide: JwtService, useValue: jwt },
        { provide: EmailServerService, useValue: email },
        { provide: ImpersonationService, useValue: {} },
        { provide: LinkUserGroupService, useValue: linkUserGroup },
        { provide: SubscriptionCheckService, useValue: subscriptionCheck },
        {
          provide: SettingsService,
          useValue: { get: async (key: string) => settings[key] ?? null },
        },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  afterEach(() => jest.restoreAllMocks());

  /** Starts a login and makes the provider answer it. */
  async function startLogin(redirectUri?: string): Promise<OidcLoginChecks> {
    const { url, checks } = await service.buildOidcLoginRequest(redirectUri);
    expect(new URL(url).searchParams.get('state')).toBe(checks.state);
    op.idTokenNonce = checks.nonce;
    return checks;
  }

  describe('buildOidcLoginRequest', () => {
    it('builds a code flow request with PKCE S256, state and nonce', async () => {
      const { url, checks } = await service.buildOidcLoginRequest();
      const u = new URL(url);
      expect(`${u.origin}${u.pathname}`).toBe(`${op.issuer}/auth`);
      const p = u.searchParams;
      expect(p.get('client_id')).toBe('mmu');
      expect(p.get('redirect_uri')).toBe(CALLBACK);
      expect(p.get('response_type')).toBe('code');
      expect(p.get('scope')).toBe('openid email profile');
      expect(p.get('state')).toBe(checks.state);
      expect(p.get('nonce')).toBe(checks.nonce);
      expect(p.get('code_challenge_method')).toBe('S256');
      expect(p.get('code_challenge')).toBe(
        await calculatePKCECodeChallenge(checks.code_verifier),
      );
      expect(checks.redirect_uri).toBe(CALLBACK);
    });

    it('uses OIDC_REDIRECT_URI by default', async () => {
      process.env.OIDC_REDIRECT_URI = 'https://a.example.org/cb';
      const { url } = await service.buildOidcLoginRequest();
      expect(new URL(url).searchParams.get('redirect_uri')).toBe(
        'https://a.example.org/cb',
      );
    });

    it('accepts an allowlisted redirect_uri and refuses others with 400', async () => {
      process.env.OIDC_ALLOWED_REDIRECT_URIS = 'https://b.example.org/cb';
      const { checks } = await service.buildOidcLoginRequest(
        'https://b.example.org/cb',
      );
      expect(checks.redirect_uri).toBe('https://b.example.org/cb');
      await expect(
        service.buildOidcLoginRequest('https://evil.example.org/cb'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('generates new values for every login', async () => {
      const a = await service.buildOidcLoginRequest();
      const b = await service.buildOidcLoginRequest();
      expect(a.checks.state).not.toBe(b.checks.state);
      expect(a.checks.nonce).not.toBe(b.checks.nonce);
      expect(a.checks.code_verifier).not.toBe(b.checks.code_verifier);
    });

    it('answers 404 while OIDC login is disabled', async () => {
      settings[SettingKeys.OPENID_CONNECTION] = 'false';
      await expect(service.buildOidcLoginRequest()).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(op.discoveryCalls).toBe(0);
    });

    it('discovers the provider once, and retries after a failed discovery', async () => {
      op.discoveryDown = true;
      await expect(service.buildOidcLoginRequest()).rejects.toThrow();
      op.discoveryDown = false;
      const checks = await startLogin();
      await service.exchangeOidcCode(
        { code: 'c', state: checks.state },
        checks,
      );
      await service.buildOidcLoginRequest();
      // The failed one and the one that is kept.
      expect(op.discoveryCalls).toBe(2);
    });
  });

  describe('exchangeOidcCode', () => {
    it('sends the PKCE verifier with the code and creates the account', async () => {
      const checks = await startLogin();
      await expect(
        service.exchangeOidcCode(
          { code: 'the-code', state: checks.state, iss: op.issuer },
          checks,
        ),
      ).resolves.toBe('mmu-jwt');

      expect(op.tokenRequests).toHaveLength(1);
      const sent = op.tokenRequests[0];
      expect(sent.get('grant_type')).toBe('authorization_code');
      expect(sent.get('code')).toBe('the-code');
      expect(sent.get('code_verifier')).toBe(checks.code_verifier);
      expect(sent.get('redirect_uri')).toBe(CALLBACK);
      expect(linkUserGroup.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          mail: 'jane@example.org',
          oidcCreation: true,
        }),
      );
      // The login is counted on the new account (admin page, #800).
      expect(users.recordLogin).toHaveBeenCalledWith(7);
    });

    const basic = `Basic ${Buffer.from('mmu:client%2Dsecret').toString('base64')}`;
    it.each([
      ['Basic when nothing is announced', undefined, basic, null],
      [
        'Basic when both are announced',
        ['client_secret_post', 'client_secret_basic'],
        basic,
        null,
      ],
      [
        'POST when Basic is not announced',
        ['client_secret_post'],
        undefined,
        'client-secret',
      ],
    ])(
      'authenticates the client with %s',
      async (_label, methods, authorization, secret) => {
        op.tokenAuthMethods = methods;
        const checks = await startLogin();
        await service.exchangeOidcCode(
          { code: 'c', state: checks.state },
          checks,
        );
        expect(op.tokenAuthorizations).toEqual([authorization]);
        expect(op.tokenRequests[0].get('client_secret')).toBe(secret);
      },
    );

    it('accepts an OIDC_ISSUER with a trailing slash', async () => {
      process.env.OIDC_ISSUER = `${op.issuer}/`;
      const checks = await startLogin();
      await expect(
        service.exchangeOidcCode(
          { code: 'c', state: checks.state, iss: op.issuer },
          checks,
        ),
      ).resolves.toBe('mmu-jwt');
    });

    it('refuses a userinfo answer about another user', async () => {
      const checks = await startLogin();
      op.idTokenClaims = { sub: 'user-2' };
      const error = await service
        .exchangeOidcCode({ code: 'c', state: checks.state }, checks)
        .catch((e) => e);
      expect(error.getResponse().error).toBe('login_required');
      expect(jwt.sign).not.toHaveBeenCalled();
    });

    it('accepts a callback without iss (the discovered issuer is used)', async () => {
      const checks = await startLogin();
      await expect(
        service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
      ).resolves.toBe('mmu-jwt');
    });

    it('uses the redirect URI of the login, not the one in the body', async () => {
      process.env.OIDC_ALLOWED_REDIRECT_URIS = 'https://b.example.org/cb';
      const checks = await startLogin('https://b.example.org/cb');
      await service.exchangeOidcCode(
        { code: 'c', state: checks.state, redirectUri: CALLBACK },
        checks,
      );
      expect(op.tokenRequests[0].get('redirect_uri')).toBe(
        'https://b.example.org/cb',
      );
    });

    it('answers 401 login_required without login cookie, before any provider call', async () => {
      const error = await service
        .exchangeOidcCode({ code: 'c', state: 's' }, null)
        .catch((e) => e);
      expect(error).toBeInstanceOf(UnauthorizedException);
      expect(error.getResponse().error).toBe('login_required');
      expect(op.discoveryCalls).toBe(0);
      expect(op.tokenRequests).toHaveLength(0);
    });

    it.each([
      ['a state mismatch', { state: 'attacker-state' }],
      ['a missing state', { state: undefined }],
      ['an iss from another issuer', { iss: 'https://evil.example.org' }],
    ])(
      'answers 401 login_required on %s, without exchanging the code',
      async (_label, override) => {
        const checks = await startLogin();
        const error = await service
          .exchangeOidcCode(
            { code: 'c', state: checks.state, ...override },
            checks,
          )
          .catch((e) => e);
        expect(error).toBeInstanceOf(UnauthorizedException);
        expect(error.getResponse().error).toBe('login_required');
        expect(op.tokenRequests).toHaveLength(0);
        expect(jwt.sign).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['does not match', 'another-nonce'],
      ['is missing', undefined],
    ])(
      'answers 401 login_required when the ID token nonce %s',
      async (_label, nonce) => {
        const checks = await startLogin();
        op.idTokenNonce = nonce;
        const error = await service
          .exchangeOidcCode({ code: 'c', state: checks.state }, checks)
          .catch((e) => e);
        expect(error).toBeInstanceOf(UnauthorizedException);
        expect(error.getResponse().error).toBe('login_required');
        expect(jwt.sign).not.toHaveBeenCalled();
      },
    );

    it('answers 401 when the provider refuses the code (e.g. wrong verifier)', async () => {
      const checks = await startLogin();
      op.tokenError = 'invalid_grant';
      await expect(
        service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('answers 404 while OIDC login is disabled', async () => {
      const checks = await startLogin();
      settings[SettingKeys.OPENID_CONNECTION] = 'false';
      await expect(
        service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it.each([
      ['https://evil.example.org/auth/openId-callback'],
      ['https://mmu.example.org/auth/openId-callback/'],
      [42],
    ])(
      'refuses a body redirectUri %p outside the allowlist with 400',
      async (uri) => {
        const checks = await startLogin();
        await expect(
          service.exchangeOidcCode(
            { code: 'c', state: checks.state, redirectUri: uri as string },
            checks,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(op.tokenRequests).toHaveLength(0);
      },
    );

    it('answers 400 without code', async () => {
      const checks = await startLogin();
      await expect(
        service.exchangeOidcCode({ code: '', state: checks.state }, checks),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('answers 401 when the provider sends no email', async () => {
      const checks = await startLogin();
      op.userinfo = { sub: 'user-1' };
      await expect(
        service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    describe('existing password account', () => {
      beforeEach(() => {
        users.findOneByMail.mockResolvedValue({
          id: 3,
          mail: 'jane@example.org',
          password: bcrypt.hashSync('local-password', 4),
        });
      });

      it('logs in when the provider says the email is verified', async () => {
        const checks = await startLogin();
        await expect(
          service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
        ).resolves.toBe('mmu-jwt');
        expect(linkUserGroup.createUser).not.toHaveBeenCalled();
      });

      it('uses email_verified from the ID token when userinfo lacks it', async () => {
        const checks = await startLogin();
        op.userinfo = { sub: 'user-1', email: 'jane@example.org' };
        op.idTokenClaims = { email_verified: true };
        await expect(
          service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
        ).resolves.toBe('mmu-jwt');
      });

      it('refuses with 403 when the email is not verified', async () => {
        const checks = await startLogin();
        op.userinfo = {
          sub: 'user-1',
          email: 'jane@example.org',
          email_verified: false,
        };
        await expect(
          service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(jwt.sign).not.toHaveBeenCalled();
      });
    });

    describe('existing account created by an OIDC login', () => {
      const unverified = {
        sub: 'user-1',
        email: 'jane@example.org',
        email_verified: false,
      };

      it('logs in without a verified email (its password is empty)', async () => {
        users.findOneByMail.mockResolvedValue({
          id: 3,
          mail: 'jane@example.org',
          password: bcrypt.hashSync('', 4),
        });
        const checks = await startLogin();
        op.userinfo = unverified;
        await expect(
          service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
        ).resolves.toBe('mmu-jwt');
        expect(linkUserGroup.createUser).not.toHaveBeenCalled();
      });

      it.each([
        ['no password at all', null],
        ['a password hash that is not the empty password', undefined],
      ])(
        'refuses an unverified email with 403 for an account with %s',
        async (_label, password) => {
          users.findOneByMail.mockResolvedValue({
            id: 3,
            mail: 'jane@example.org',
            password:
              password === undefined ? bcrypt.hashSync('x', 4) : password,
          });
          const checks = await startLogin();
          op.userinfo = unverified;
          await expect(
            service.exchangeOidcCode(
              { code: 'c', state: checks.state },
              checks,
            ),
          ).rejects.toBeInstanceOf(ForbiddenException);
          expect(jwt.sign).not.toHaveBeenCalled();
        },
      );
    });
  });

  describe('subscription check (SUBSCRIPTION_CHECK_URL)', () => {
    it('adds the subscription claims to the token of an active subscriber', async () => {
      subscriptionCheck.checkLogin.mockResolvedValue({
        email: 'jane@example.org',
        subscriptionCheck: true,
      });
      const checks = await startLogin();
      await expect(
        service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
      ).resolves.toBe('mmu-jwt');
      expect(subscriptionCheck.checkLogin).toHaveBeenCalledWith(
        'jane@example.org',
        false,
      );
      expect(jwt.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'jane@example.org',
          subscriptionCheck: true,
        }),
      );
    });

    it.each([
      ['an admin', true],
      ['a regular user', false],
    ])(
      'tells the check whether an existing account is %s',
      async (_label, isAdmin) => {
        users.findOneByMail.mockResolvedValue({
          id: 3,
          mail: 'jane@example.org',
          password: bcrypt.hashSync('', 4),
          _isAdmin: isAdmin,
        });
        const checks = await startLogin();
        await service.exchangeOidcCode(
          { code: 'c', state: checks.state },
          checks,
        );
        expect(subscriptionCheck.checkLogin).toHaveBeenCalledWith(
          'jane@example.org',
          isAdmin,
        );
      },
    );

    it('refuses an inactive subscription before creating the account, without an error mail', async () => {
      const refused = new ForbiddenException('Subscription required');
      subscriptionCheck.checkLogin.mockRejectedValue(refused);
      const checks = await startLogin();
      await expect(
        service.exchangeOidcCode({ code: 'c', state: checks.state }, checks),
      ).rejects.toMatchObject({ status: 403 });
      expect(linkUserGroup.createUser).not.toHaveBeenCalled();
      expect(users.recordLogin).not.toHaveBeenCalled();
      expect(email.sendInternalServerErrorNotification).not.toHaveBeenCalled();
    });
  });
});
