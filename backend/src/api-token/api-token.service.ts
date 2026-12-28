import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { ApiToken } from './entities/api-token.entity';
import { User } from '../BaseEntities/users/entities/user.entity';
import { CreateApiTokenDto } from './dto/create-api-token.dto';
import {
  API_TOKEN_LAST_USED_RESOLUTION_MS,
  API_TOKEN_PREFIX,
  API_TOKEN_SHOWN_LENGTH,
  API_TOKENS_MAX_PER_USER,
} from './api-token.constants';

const DAY_MS = 24 * 60 * 60 * 1000;

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** What the guard needs about the owner of a valid token. */
export type ApiTokenOwner = Pick<
  User,
  | 'id'
  | 'name'
  | 'mail'
  | 'isEmailConfirmed'
  | 'termsValidatedAt'
  | 'suspendedAt'
  | '_isAdmin'
>;

@Injectable()
export class ApiTokenService {
  constructor(
    @InjectRepository(ApiToken)
    private readonly tokens: Repository<ApiToken>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  list(userId: number): Promise<ApiToken[]> {
    return this.tokens.find({
      where: { userId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  /** Creates a token. The clear token is in the answer, and nowhere else. */
  async create(
    userId: number,
    dto: CreateApiTokenDto,
  ): Promise<{ token: string; apiToken: ApiToken }> {
    if (
      (await this.tokens.count({ where: { userId } })) >=
      API_TOKENS_MAX_PER_USER
    ) {
      throw new BadRequestException(
        `At most ${API_TOKENS_MAX_PER_USER} API tokens per user: revoke one first.`,
      );
    }
    const token = API_TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const saved = await this.tokens.save(
      this.tokens.create({
        userId,
        name: dto.name.trim(),
        scope: dto.scope,
        tokenHash: hashToken(token),
        prefix: token.slice(0, API_TOKEN_SHOWN_LENGTH),
        lastUsedAt: null,
        expiresAt: dto.expiresInDays
          ? new Date(Date.now() + dto.expiresInDays * DAY_MS)
          : null,
      }),
    );
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { tokenHash, ...apiToken } = saved;
    return { token, apiToken: apiToken as ApiToken };
  }

  async revoke(userId: number, id: number): Promise<void> {
    const result = await this.tokens.delete({ id, userId });
    if (!result.affected) {
      throw new NotFoundException('API token not found');
    }
  }

  async revokeAll(userId: number): Promise<number> {
    const result = await this.tokens.delete({ userId });
    return result.affected ?? 0;
  }

  /**
   * The token and its owner, or null when the token is unknown or expired.
   * Records when it was last used (at most once a minute).
   */
  async authenticate(
    token: string,
  ): Promise<{ apiToken: ApiToken; owner: ApiTokenOwner } | null> {
    if (!token.startsWith(API_TOKEN_PREFIX) || token.length > 200) {
      return null;
    }
    const apiToken = await this.tokens.findOne({
      where: { tokenHash: hashToken(token) },
    });
    if (!apiToken) return null;
    const now = Date.now();
    if (apiToken.expiresAt && apiToken.expiresAt.getTime() <= now) {
      return null;
    }
    const owner = await this.users.findOne({
      where: { id: apiToken.userId },
      select: {
        id: true,
        name: true,
        mail: true,
        isEmailConfirmed: true,
        termsValidatedAt: true,
        suspendedAt: true,
        _isAdmin: true,
      },
    });
    if (!owner) return null;
    if (
      !apiToken.lastUsedAt ||
      now - apiToken.lastUsedAt.getTime() > API_TOKEN_LAST_USED_RESOLUTION_MS
    ) {
      apiToken.lastUsedAt = new Date(now);
      await this.tokens.update(
        { id: apiToken.id },
        { lastUsedAt: apiToken.lastUsedAt },
      );
    }
    return { apiToken, owner };
  }
}
