import {
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { ErrorCode } from '../utils/error.code';
import type { Plan } from '../plans/plans';

/** JWT claims added to the tokens of users whose subscription is checked. */
export type SubscriptionClaims = { email: string; subscriptionCheck: true };

type Answer = { active: boolean; plan: Plan };
type CacheEntry = Answer & { checkedAt: number };

const DEFAULT_CACHE_SECONDS = 300;
const REQUEST_TIMEOUT_MS = 5000;
/** A last known answer older than this is not reused when the app is down. */
const STALE_LIMIT_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 10000;

/** Marks the errors thrown by this service, so callers can let them through. */
const SUBSCRIPTION_ERROR = Symbol('subscriptionCheckError');

/**
 * Optional subscription check against an external authorization app.
 *
 * Off unless SUBSCRIPTION_CHECK_URL is set. When on, every non-admin login
 * (OIDC or password) asks `GET <url>/internal/subscription-status?email=…`
 * (header X-Internal-Token: SUBSCRIPTION_CHECK_TOKEN) and is refused when the
 * subscription is not active. The tokens issued then carry
 * `subscriptionCheck: true`, and the AuthGuard checks them again with a short
 * cache, so a subscription that ends is enforced within the cache lifetime.
 *
 * With PLANS_ENABLED=true nobody is refused: without a subscription a user has
 * the Free plan, and PlansService applies the limits of the plan.
 */
@Injectable()
export class SubscriptionCheckService {
  private readonly logger = new CustomLogger();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<Answer | null>>();

  static isSubscriptionError(error: unknown): error is HttpException {
    return (
      error instanceof HttpException &&
      (error as any)[SUBSCRIPTION_ERROR] === true
    );
  }

  isEnabled(): boolean {
    return Boolean(process.env.SUBSCRIPTION_CHECK_URL);
  }

  /** Users without a subscription get the Free plan instead of a refusal. */
  plansEnabled(): boolean {
    return this.isEnabled() && process.env.PLANS_ENABLED === 'true';
  }

  /**
   * The user's plan. When it cannot be known: null if
   * SUBSCRIPTION_CHECK_FAIL_OPEN=true, else a 503.
   */
  async planFor(email: string): Promise<Plan | null> {
    const answer = await this.lookup(email, false);
    if (answer) return answer.plan;
    if (this.failOpen()) return null;
    throw this.unavailable();
  }

  /**
   * Called when a token is about to be issued. Throws when the user may not
   * log in; returns the claims to add to the token, or an empty object when
   * the user is not checked (feature off, admin).
   */
  async checkLogin(
    email: string,
    isAdmin: boolean,
  ): Promise<SubscriptionClaims | Record<string, never>> {
    if (!this.isEnabled() || isAdmin) {
      return {};
    }
    if (typeof email !== 'string' || !email) {
      throw this.refused();
    }
    if (this.plansEnabled()) {
      // Nobody is refused; asked now so that a new subscription counts at once.
      await this.lookup(email, true);
      return { email, subscriptionCheck: true };
    }
    // Always ask at login: someone who just subscribed must get in at once.
    await this.assertActive(email, true);
    return { email, subscriptionCheck: true };
  }

  /** Called by the AuthGuard on each authenticated request (cached). */
  async checkToken(payload: {
    email?: string;
    subscriptionCheck?: boolean;
  }): Promise<void> {
    if (
      !this.isEnabled() ||
      this.plansEnabled() ||
      payload?.subscriptionCheck !== true
    ) {
      return;
    }
    if (typeof payload.email !== 'string' || !payload.email) {
      throw this.refused();
    }
    await this.assertActive(payload.email, false);
  }

  private async assertActive(email: string, fresh: boolean): Promise<void> {
    const answer = await this.lookup(email, fresh);
    if (answer) {
      if (!answer.active) throw this.refused();
      return;
    }
    if (this.failOpen()) {
      this.logger.warn(
        'Subscription check unavailable, letting the user in (SUBSCRIPTION_CHECK_FAIL_OPEN=true)',
      );
      return;
    }
    throw this.unavailable();
  }

  /**
   * What the authorization app says about the user, from the cache unless
   * `fresh`. When it is unreachable or answers an error: the last answer if it
   * is recent enough, else null.
   */
  private async lookup(email: string, fresh: boolean): Promise<Answer | null> {
    const key = email.trim().toLowerCase();
    const cached = this.cache.get(key);
    if (!fresh && cached && Date.now() - cached.checkedAt < this.ttlMs()) {
      return cached;
    }
    const answer = await this.fetchDeduplicated(key, email);
    if (answer) {
      this.store(key, answer);
      return answer;
    }
    return cached && Date.now() - cached.checkedAt < STALE_LIMIT_MS
      ? cached
      : null;
  }

  private fetchDeduplicated(
    key: string,
    email: string,
  ): Promise<Answer | null> {
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const request = this.fetchStatus(email).finally(() =>
      this.inFlight.delete(key),
    );
    this.inFlight.set(key, request);
    return request;
  }

  /** The authorization app's answer, `null` when it can't tell. */
  private async fetchStatus(email: string): Promise<Answer | null> {
    const base = String(process.env.SUBSCRIPTION_CHECK_URL).replace(/\/+$/, '');
    const url = `${base}/internal/subscription-status?email=${encodeURIComponent(email)}`;
    try {
      const response = await fetch(url, {
        headers: {
          'X-Internal-Token': process.env.SUBSCRIPTION_CHECK_TOKEN ?? '',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        this.logger.error(
          `Subscription check answered HTTP ${response.status}`,
          '',
        );
        return null;
      }
      const body = await response.json();
      if (typeof body?.active !== 'boolean') {
        this.logger.error('Subscription check answered without `active`', '');
        return null;
      }
      // An app that knows no plan yet: its subscribers have Pro.
      const paid: Plan = body.plan === 'max' ? 'max' : 'pro';
      return { active: body.active, plan: body.active ? paid : 'free' };
    } catch (error) {
      const failure = error as Error | undefined;
      this.logger.error(
        `Subscription check failed: ${failure?.message ?? error}`,
        failure?.stack ?? '',
      );
      return null;
    }
  }

  private store(email: string, answer: Answer) {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const limit = Date.now() - STALE_LIMIT_MS;
      for (const [key, entry] of this.cache) {
        if (entry.checkedAt < limit) this.cache.delete(key);
      }
      if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.clear();
    }
    this.cache.set(email, { ...answer, checkedAt: Date.now() });
  }

  private ttlMs(): number {
    const seconds = Number(process.env.SUBSCRIPTION_CHECK_CACHE_SECONDS);
    return (
      (Number.isFinite(seconds) && seconds >= 0
        ? seconds
        : DEFAULT_CACHE_SECONDS) * 1000
    );
  }

  private failOpen(): boolean {
    return process.env.SUBSCRIPTION_CHECK_FAIL_OPEN === 'true';
  }

  private refused(): HttpException {
    return this.mark(
      new ForbiddenException({
        statusCode: 403,
        message: 'An active subscription is required.',
        code: ErrorCode.SUBSCRIPTION_REQUIRED,
        subscriptionUrl: process.env.SUBSCRIPTION_PORTAL_URL || null,
      }),
    );
  }

  private unavailable(): HttpException {
    return this.mark(
      new ServiceUnavailableException({
        statusCode: 503,
        message: 'The subscription check is unavailable, try again later.',
        code: ErrorCode.SUBSCRIPTION_CHECK_UNAVAILABLE,
      }),
    );
  }

  private mark(error: HttpException): HttpException {
    (error as any)[SUBSCRIPTION_ERROR] = true;
    return error;
  }
}
