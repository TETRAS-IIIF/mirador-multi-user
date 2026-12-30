import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SubscriptionCheckService } from './subscription-check.service';

const ENV_KEYS = [
  'SUBSCRIPTION_CHECK_URL',
  'SUBSCRIPTION_CHECK_TOKEN',
  'SUBSCRIPTION_CHECK_FAIL_OPEN',
  'SUBSCRIPTION_CHECK_CACHE_SECONDS',
  'SUBSCRIPTION_PORTAL_URL',
  'PLANS_ENABLED',
];

const answer = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);

describe('SubscriptionCheckService', () => {
  let service: SubscriptionCheckService;
  let fetchMock: jest.SpyInstance;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    fetchMock = jest.spyOn(global, 'fetch');
    service = new SubscriptionCheckService();
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => {});
    jest.spyOn((service as any).logger, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    fetchMock.mockRestore();
    jest.useRealTimers();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  const enable = () => {
    process.env.SUBSCRIPTION_CHECK_URL = 'http://auth-app.test/';
    process.env.SUBSCRIPTION_CHECK_TOKEN = 'internal-token';
    process.env.SUBSCRIPTION_PORTAL_URL = 'https://pay.example.org';
  };

  describe('when SUBSCRIPTION_CHECK_URL is not set', () => {
    it('lets every login through without calling anything', async () => {
      await expect(service.checkLogin('a@example.org', false)).resolves.toEqual(
        {},
      );
      await expect(
        service.checkToken({ email: 'a@example.org', subscriptionCheck: true }),
      ).resolves.toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('when enabled', () => {
    beforeEach(enable);

    it('lets an active subscriber in and returns the token claims', async () => {
      fetchMock.mockImplementation(() =>
        answer({ active: true, status: 'active', currentPeriodEnd: 1 }),
      );
      await expect(service.checkLogin('A@Example.org', false)).resolves.toEqual(
        { email: 'A@Example.org', subscriptionCheck: true },
      );
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://auth-app.test/internal/subscription-status?email=A%40Example.org',
      );
      expect(init.headers['X-Internal-Token']).toBe('internal-token');
    });

    it('refuses an inactive subscription with SUBSCRIPTION_REQUIRED', async () => {
      fetchMock.mockImplementation(() =>
        answer({ active: false, status: 'canceled', currentPeriodEnd: 1 }),
      );
      const error = await service
        .checkLogin('a@example.org', false)
        .catch((e) => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.getResponse()).toMatchObject({
        code: 'SUBSCRIPTION_REQUIRED',
        subscriptionUrl: 'https://pay.example.org',
      });
      expect(SubscriptionCheckService.isSubscriptionError(error)).toBe(true);
    });

    it('exempts admins', async () => {
      await expect(
        service.checkLogin('admin@example.org', true),
      ).resolves.toEqual({});
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a login without email', async () => {
      await expect(service.checkLogin(undefined as any, false)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('fails closed by default when the app is unreachable', async () => {
      fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
      const error = await service
        .checkLogin('a@example.org', false)
        .catch((e) => e);
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(error.getResponse()).toMatchObject({
        code: 'SUBSCRIPTION_CHECK_UNAVAILABLE',
      });
    });

    it('treats an error status or a malformed answer as unreachable', async () => {
      fetchMock.mockImplementationOnce(() => answer({}, 503));
      await expect(service.checkLogin('a@example.org', false)).rejects.toThrow(
        ServiceUnavailableException,
      );
      fetchMock.mockImplementationOnce(() => answer({ status: 'active' }));
      await expect(service.checkLogin('a@example.org', false)).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it('fails open when SUBSCRIPTION_CHECK_FAIL_OPEN=true', async () => {
      process.env.SUBSCRIPTION_CHECK_FAIL_OPEN = 'true';
      fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(service.checkLogin('a@example.org', false)).resolves.toEqual(
        { email: 'a@example.org', subscriptionCheck: true },
      );
    });

    it('always asks again at login, even with a cached answer', async () => {
      fetchMock.mockImplementationOnce(() => answer({ active: false }));
      await expect(service.checkLogin('a@example.org', false)).rejects.toThrow(
        ForbiddenException,
      );
      fetchMock.mockImplementationOnce(() => answer({ active: true }));
      await expect(service.checkLogin('a@example.org', false)).resolves.toEqual(
        expect.objectContaining({ subscriptionCheck: true }),
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    describe('checkToken', () => {
      const payload = { email: 'a@example.org', subscriptionCheck: true };

      it('ignores tokens without the subscriptionCheck claim', async () => {
        await service.checkToken({ email: 'a@example.org' });
        await service.checkToken({} as any);
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it('caches the answer for the cache lifetime', async () => {
        jest.useFakeTimers({ now: 1_000_000, doNotFake: ['nextTick'] });
        fetchMock.mockImplementation(() => answer({ active: true }));
        await service.checkToken(payload);
        await service.checkToken(payload);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // Subscription cancelled: enforced once the cache expires.
        fetchMock.mockImplementation(() => answer({ active: false }));
        jest.setSystemTime(1_000_000 + 301_000);
        await expect(service.checkToken(payload)).rejects.toThrow(
          ForbiddenException,
        );
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });

      it('honours SUBSCRIPTION_CHECK_CACHE_SECONDS', async () => {
        process.env.SUBSCRIPTION_CHECK_CACHE_SECONDS = '0';
        fetchMock.mockImplementation(() => answer({ active: true }));
        await service.checkToken(payload);
        await service.checkToken(payload);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });

      it('keeps the last known answer while the app is unreachable', async () => {
        process.env.SUBSCRIPTION_CHECK_CACHE_SECONDS = '0';
        fetchMock.mockImplementationOnce(() => answer({ active: true }));
        await service.checkToken(payload);
        fetchMock.mockRejectedValue(new Error('timeout'));
        await expect(service.checkToken(payload)).resolves.toBeUndefined();
      });

      it('fails closed for an unknown user while the app is unreachable', async () => {
        fetchMock.mockRejectedValue(new Error('timeout'));
        await expect(service.checkToken(payload)).rejects.toThrow(
          ServiceUnavailableException,
        );
      });

      it('refuses a claim without email', async () => {
        await expect(
          service.checkToken({ subscriptionCheck: true }),
        ).rejects.toThrow(ForbiddenException);
      });

      it('shares one request between concurrent checks', async () => {
        fetchMock.mockImplementation(() => answer({ active: true }));
        await Promise.all([
          service.checkToken(payload),
          service.checkToken(payload),
          service.checkToken(payload),
        ]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('with PLANS_ENABLED=true', () => {
    beforeEach(() => {
      enable();
      process.env.PLANS_ENABLED = 'true';
    });

    it.each([
      [{ active: true, plan: 'max' }, 'max'],
      [{ active: true, plan: 'pro' }, 'pro'],
      // A subscription app that knows no plan yet.
      [{ active: true }, 'pro'],
      [{ active: false, plan: null }, 'free'],
    ])('reads %p as %p', async (body, plan) => {
      fetchMock.mockImplementation(() => answer(body));
      await expect(service.planFor('a@example.org')).resolves.toBe(plan);
    });

    it('lets everybody in, also when the service is down', async () => {
      fetchMock.mockImplementation(() => answer({ active: false }));
      await expect(service.checkLogin('a@example.org', false)).resolves.toEqual(
        { email: 'a@example.org', subscriptionCheck: true },
      );
      fetchMock.mockImplementation(() => answer({}, 500));
      await service.checkLogin('b@example.org', false);
      await service.checkToken({
        email: 'b@example.org',
        subscriptionCheck: true,
      });
    });

    it('unknown plan: a 503, or null when it fails open', async () => {
      fetchMock.mockImplementation(() => answer({}, 500));
      await expect(service.planFor('a@example.org')).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      process.env.SUBSCRIPTION_CHECK_FAIL_OPEN = 'true';
      await expect(service.planFor('a@example.org')).resolves.toBeNull();
    });

    it('is off without a subscription service', () => {
      delete process.env.SUBSCRIPTION_CHECK_URL;
      expect(service.plansEnabled()).toBe(false);
    });
  });
});
