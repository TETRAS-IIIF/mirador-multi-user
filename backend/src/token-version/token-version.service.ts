import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../BaseEntities/users/entities/user.entity';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { ErrorCode } from '../utils/error.code';

/** What the guard needs to know about the user behind a token. */
type TokenUser = {
  tokenVersion: number;
  isEmailConfirmed: boolean;
  suspended: boolean;
};
type CacheEntry = { user: TokenUser | null; loadedAt: number };

const DEFAULT_CACHE_SECONDS = 30;
const MAX_CACHE_ENTRIES = 10000;

/**
 * Login token revocation.
 *
 * Every user has a `tokenVersion`; the tokens issued for them carry it in the
 * `tv` claim. Raising the version (password or email change, "log out
 * everywhere") makes every token issued before unusable. Tokens without `tv`
 * (issued before this feature) count as version 0, so nobody is logged out
 * by the upgrade itself.
 *
 * The AuthGuard checks each request against the user row, cached in memory
 * for TOKEN_VERSION_CACHE_SECONDS (per backend process). A revocation made by
 * this process takes effect at once; one made by another process within that
 * delay.
 */
@Injectable()
export class TokenVersionService {
  private readonly logger = new CustomLogger();
  private readonly cache = new Map<number, CacheEntry>();

  constructor(
    @InjectRepository(User) private readonly userRepository: Repository<User>,
  ) {}

  /**
   * Throws when the token's user is gone, suspended, unconfirmed, or the
   * token revoked.
   */
  async checkToken(payload: { sub?: unknown; tv?: unknown }): Promise<void> {
    const userId = Number(payload?.sub);
    if (!Number.isInteger(userId)) {
      throw new UnauthorizedException();
    }
    const user = await this.load(userId);
    if (!user) {
      throw new UnauthorizedException();
    }
    const version = payload.tv === undefined ? 0 : payload.tv;
    if (version !== user.tokenVersion) {
      throw new UnauthorizedException();
    }
    // Suspending also revokes the tokens; this covers any issued meanwhile.
    if (user.suspended) {
      throw new UnauthorizedException();
    }
    if (!user.isEmailConfirmed) {
      throw new ForbiddenException({
        message: 'Email address is not confirmed.',
        code: ErrorCode.EMAIL_NOT_CONFIRMED,
      });
    }
  }

  /** Revokes every token issued so far for the user. Returns the new version. */
  async revoke(userId: number): Promise<number> {
    await this.userRepository.increment({ id: userId }, 'tokenVersion', 1);
    this.forget(userId);
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: { id: true, tokenVersion: true },
    });
    return user?.tokenVersion ?? 0;
  }

  /** Drops the cached state of a user (e.g. after deleting the account). */
  forget(userId: number): void {
    this.cache.delete(Number(userId));
  }

  private async load(userId: number): Promise<TokenUser | null> {
    const cached = this.cache.get(userId);
    if (cached && Date.now() - cached.loadedAt < this.ttlMs()) {
      return cached.user;
    }
    let row: User | null;
    try {
      row = await this.userRepository.findOne({
        where: { id: userId },
        select: {
          id: true,
          tokenVersion: true,
          isEmailConfirmed: true,
          suspendedAt: true,
        },
      });
    } catch (error) {
      this.logger.error(
        `Token check: user lookup failed: ${error?.message ?? error}`,
        error?.stack ?? '',
      );
      throw new ServiceUnavailableException();
    }
    const user = row
      ? {
          tokenVersion: row.tokenVersion ?? 0,
          isEmailConfirmed: Boolean(row.isEmailConfirmed),
          suspended: Boolean(row.suspendedAt),
        }
      : null;
    this.store(userId, user);
    return user;
  }

  private store(userId: number, user: TokenUser | null) {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const limit = Date.now() - this.ttlMs();
      for (const [key, entry] of this.cache) {
        if (entry.loadedAt < limit) this.cache.delete(key);
      }
      if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.clear();
    }
    this.cache.set(userId, { user, loadedAt: Date.now() });
  }

  private ttlMs(): number {
    const seconds = Number(process.env.TOKEN_VERSION_CACHE_SECONDS);
    return (
      (process.env.TOKEN_VERSION_CACHE_SECONDS !== undefined &&
      process.env.TOKEN_VERSION_CACHE_SECONDS !== '' &&
      Number.isFinite(seconds) &&
      seconds >= 0
        ? seconds
        : DEFAULT_CACHE_SECONDS) * 1000
    );
  }
}
