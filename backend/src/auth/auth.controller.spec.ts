import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { NEUTRAL_EMAIL_ANSWER } from './dto/email-request.dto';
import { AuthGuard } from './auth.guard';
import {
  INestApplication,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import request from 'supertest';
import { encodeOidcLoginChecks, OidcLoginChecks } from './oidc-login-cookie';
import { TokenVersionService } from '../token-version/token-version.service';

describe('AuthController', () => {
  let controller: AuthController;
  let service: jest.Mocked<AuthService>;
  const tokenVersions = { revoke: jest.fn() };

  beforeEach(async () => {
    const serviceMock: Partial<jest.Mocked<AuthService>> = {
      signIn: jest.fn(),
      findProfile: jest.fn(),
      forgotPassword: jest.fn(),
      resetPassword: jest.fn(),
      exchangeOidcCode: jest.fn(),
      gettingOidcDisconnectUrl: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: serviceMock,
        },
        { provide: TokenVersionService, useValue: tokenVersions },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: jest.fn(() => true) })
      .compile();

    controller = module.get<AuthController>(AuthController);
    service = module.get(AuthService) as jest.Mocked<AuthService>;
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('signIn() calls AuthService.signIn with dto fields and the client', async () => {
    const dto: any = {
      mail: 'user@test.com',
      password: 'pass',
      isImpersonate: false,
    };
    const resultValue = { access_token: 'jwt' } as any;
    service.signIn.mockResolvedValue(resultValue);

    const req: any = {
      ip: '203.0.113.7',
      headers: { 'user-agent': 'Firefox' },
    };
    const result = await controller.signIn(dto, req);

    expect(service.signIn).toHaveBeenCalledWith(
      'user@test.com',
      'pass',
      false,
      {
        ip: '203.0.113.7',
        userAgent: 'Firefox',
      },
    );
    expect(result).toBe(resultValue);
  });

  it('getProfile() calls AuthService.findProfile with req.user.sub', async () => {
    const req: any = { user: { sub: 123 } };
    const profile = { id: 123, mail: 'user@test.com' } as any;
    service.findProfile.mockResolvedValue(profile);

    const result = await controller.getProfile(req);

    expect(service.findProfile).toHaveBeenCalledWith(123);
    expect(result).toBe(profile);
  });

  it('forgotPassword() calls AuthService.forgotPassword and answers neutrally', () => {
    const email = 'user@test.com';

    const result = controller.forgotPassword({ email });

    expect(service.forgotPassword).toHaveBeenCalledWith(email);
    expect(result).toEqual(NEUTRAL_EMAIL_ANSWER);
  });

  it('resetPassword() calls AuthService.resetPassword with token and password', async () => {
    const token = 'token';
    const password = 'newPass';
    service.resetPassword.mockResolvedValue(undefined);

    const result = await controller.resetPassword({ token, password });

    expect(service.resetPassword).toHaveBeenCalledWith(token, password);
    expect(result).toBeUndefined();
  });

  it('logoutEverywhere() revokes the tokens of req.user.sub', async () => {
    service.gettingOidcDisconnectUrl.mockResolvedValue({
      url: 'https://idp/out',
    });
    await expect(
      controller.logoutEverywhere({ user: { sub: 4 } }),
    ).resolves.toEqual({ url: 'https://idp/out' });
    expect(tokenVersions.revoke).toHaveBeenCalledWith(4);
  });
});

describe('AuthController (OIDC login over HTTP)', () => {
  const previousEnv = { ...process.env };
  const checks: OidcLoginChecks = {
    state: 'state-1',
    nonce: 'nonce-1',
    code_verifier: 'verifier-1',
    redirect_uri: 'https://mmu.example.org/auth/openId-callback',
  };
  let app: INestApplication;
  let service: {
    buildOidcLoginRequest: jest.Mock;
    exchangeOidcCode: jest.Mock;
  };
  const cookies = (res: request.Response): string[] =>
    (res.headers['set-cookie'] as unknown as string[]) ?? [];

  beforeEach(async () => {
    process.env.BACKEND_URL = 'http://localhost:3000';
    delete process.env.OIDC_LOGIN_COOKIE_SAMESITE;
    service = {
      buildOidcLoginRequest: jest.fn().mockResolvedValue({
        url: 'https://kc.example.org/auth?state=state-1',
        checks,
      }),
      exchangeOidcCode: jest.fn().mockResolvedValue('jwt-token'),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: service },
        {
          provide: TokenVersionService,
          useValue: { revoke: jest.fn() },
        },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    process.env = { ...previousEnv };
  });

  describe('GET /auth/oidc/login', () => {
    it('stores the checks in a short-lived httpOnly Lax cookie and redirects to the provider', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/oidc/login')
        .expect(302);

      expect(res.headers.location).toBe(
        'https://kc.example.org/auth?state=state-1',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      const cookie = cookies(res).find((c) => c.startsWith('mmu_oidc_login='));
      expect(cookie).toContain(
        `mmu_oidc_login=${encodeOidcLoginChecks(checks)}`,
      );
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Max-Age=600');
      expect(cookie).toContain('Path=/');
      expect(cookie).not.toContain('Domain=');
      expect(cookie).not.toContain('Secure');
      expect(service.buildOidcLoginRequest).toHaveBeenCalledWith(undefined);
    });

    it('passes redirect_uri on to the service', async () => {
      await request(app.getHttpServer())
        .get('/auth/oidc/login')
        .query({ redirect_uri: 'https://b.example.org/cb' })
        .expect(302);
      expect(service.buildOidcLoginRequest).toHaveBeenCalledWith(
        'https://b.example.org/cb',
      );
    });

    it('uses a Secure __Host- cookie when the backend is served over HTTPS', async () => {
      process.env.BACKEND_URL = 'https://mmu-backend.example.org';
      const res = await request(app.getHttpServer())
        .get('/auth/oidc/login')
        .expect(302);
      const cookie = cookies(res).find((c) =>
        c.startsWith('__Host-mmu_oidc_login='),
      );
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('Path=/');
      expect(cookie).not.toContain('Domain=');
    });

    it('returns the error of the service (e.g. 404 while OIDC is off) without cookie', async () => {
      service.buildOidcLoginRequest.mockRejectedValue(new NotFoundException());
      const res = await request(app.getHttpServer())
        .get('/auth/oidc/login')
        .expect(404);
      expect(cookies(res)).toHaveLength(0);
    });
  });

  describe('POST /auth/openid-exchange', () => {
    it('passes the cookie checks and callback params to the service, then clears the cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/openid-exchange')
        .set('Cookie', `mmu_oidc_login=${encodeOidcLoginChecks(checks)}`)
        .send({ code: 'c', state: 'state-1', iss: 'https://kc.example.org' })
        .expect(201);

      expect(res.body).toEqual({ access_token: 'jwt-token' });
      expect(service.exchangeOidcCode).toHaveBeenCalledWith(
        {
          code: 'c',
          state: 'state-1',
          iss: 'https://kc.example.org',
          redirectUri: undefined,
        },
        checks,
        // Where the login came from, for the login history.
        expect.objectContaining({ ip: expect.any(String) }),
      );
      const cleared = cookies(res).find((c) =>
        c.startsWith('mmu_oidc_login=;'),
      );
      expect(cleared).toContain('Expires=Thu, 01 Jan 1970');
    });

    it('passes null checks without cookie, and with a malformed cookie (cleared)', async () => {
      await request(app.getHttpServer())
        .post('/auth/openid-exchange')
        .send({ code: 'c', state: 'state-1' });
      expect(service.exchangeOidcCode).toHaveBeenLastCalledWith(
        expect.anything(),
        null,
        expect.anything(),
      );

      const res = await request(app.getHttpServer())
        .post('/auth/openid-exchange')
        .set('Cookie', 'mmu_oidc_login=not-json')
        .send({ code: 'c', state: 'state-1' });
      expect(service.exchangeOidcCode).toHaveBeenLastCalledWith(
        expect.anything(),
        null,
        expect.anything(),
      );
      expect(cookies(res).some((c) => c.startsWith('mmu_oidc_login=;'))).toBe(
        true,
      );
    });

    it('returns the 401 login_required of the service and still clears the cookie', async () => {
      service.exchangeOidcCode.mockRejectedValue(
        new UnauthorizedException({
          statusCode: 401,
          message: 'x',
          error: 'login_required',
        }),
      );
      const res = await request(app.getHttpServer())
        .post('/auth/openid-exchange')
        .set('Cookie', `mmu_oidc_login=${encodeOidcLoginChecks(checks)}`)
        .send({ code: 'c', state: 'other' })
        .expect(401);
      expect(res.body.error).toBe('login_required');
      expect(cookies(res).some((c) => c.startsWith('mmu_oidc_login=;'))).toBe(
        true,
      );
    });
  });
});
