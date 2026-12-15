import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { LoginEvent, LoginMethod } from './entities/login-event.entity';
import { truncateIp } from './client-address';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';

/** Where a login request came from, as Express sees it. */
export type LoginClient = { ip?: string; userAgent?: string | string[] };

const DEFAULT_SIZE = 20;
const MAX_SIZE = 200;

/** How many logins are kept per user; 0 turns the history off. */
export function loginHistorySize(
  value = process.env.LOGIN_HISTORY_SIZE,
): number {
  if (value === undefined || value.trim() === '') return DEFAULT_SIZE;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, MAX_SIZE) : DEFAULT_SIZE;
}

@Injectable()
export class LoginHistoryService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(LoginEvent)
    private readonly events: Repository<LoginEvent>,
  ) {}

  /**
   * Records a successful login and keeps only the latest ones. Never throws:
   * a failure here must not refuse the login.
   */
  async record(
    userId: number,
    method: LoginMethod,
    client?: LoginClient,
  ): Promise<void> {
    const size = loginHistorySize();
    if (size === 0) return;
    try {
      const agent = Array.isArray(client?.userAgent)
        ? client?.userAgent[0]
        : client?.userAgent;
      await this.events.insert({
        userId,
        method,
        network: truncateIp(client?.ip),
        userAgent: agent ? agent.slice(0, 255) : null,
      });
      const kept = await this.events.find({
        where: { userId },
        order: { id: 'DESC' },
        select: { id: true },
        skip: size - 1,
        take: 1,
      });
      if (kept.length) {
        await this.events.delete({ userId, id: LessThan(kept[0].id) });
      }
    } catch (error) {
      this.logger.error(
        `Login history: could not record a login: ${error?.message ?? error}`,
        error?.stack ?? '',
      );
    }
  }

  list(userId: number): Promise<LoginEvent[]> {
    return this.events.find({
      where: { userId },
      order: { id: 'DESC' },
      take: loginHistorySize() || DEFAULT_SIZE,
    });
  }
}
