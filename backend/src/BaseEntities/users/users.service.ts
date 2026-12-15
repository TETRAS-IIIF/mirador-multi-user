import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
  HttpException,
} from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { QueryFailedError, Repository, UpdateResult } from 'typeorm';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { EmailServerService } from '../../utils/email/email.service';
import * as bcrypt from 'bcrypt';
import { Language } from '../../utils/email/utils';
import { assertPasswordPolicy } from '../../auth/password-policy';
import { TokenVersionService } from '../../token-version/token-version.service';
import { Project } from '../project/entities/project.entity';
import { Manifest } from '../manifest/entities/manifest.entity';
import { Media } from '../media/entities/media.entity';
import {
  AdminUserSort,
  AdminUsersPageQuery,
  AdminUsersQuery,
  INACTIVE_DAYS,
} from '../../user-management/admin-users.query';

/** SQL expression each admin list sort key orders by. */
const ADMIN_SORT_EXPRESSIONS: Record<AdminUserSort, string> = {
  id: 'u.id',
  mail: 'u.mail',
  name: 'u.name',
  isAdmin: 'u._isAdmin',
  isEmailConfirmed: 'u.isEmailConfirmed',
  termsValidatedAt: 'u.termsValidatedAt',
  createdAt: 'u.createdAt',
  lastConnectedAt: 'u.lastConnectedAt',
  loginCounter: 'u.loginCounter',
  projectCount: 'projectCount',
  manifestCount: 'manifestCount',
  mediaCount: 'mediaCount',
};

/** `%`, `_` and `\\` match themselves in a LIKE pattern. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** How many of each kind the admin detail page lists. */
export const ADMIN_DETAIL_LATEST = 10;

export type AdminUserDetailItem = {
  id: number;
  title: string;
  createdAt: Date;
};

export type AdminUserDetail = {
  user: UserWithContentCounts;
  latestProjects: AdminUserDetailItem[];
  latestManifests: AdminUserDetailItem[];
  latestMedia: AdminUserDetailItem[];
};

export type UserWithContentCounts = User & {
  projectCount: number;
  manifestCount: number;
  mediaCount: number;
};

@Injectable()
export class UsersService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(User) private readonly userRepository: Repository<User>,
    private readonly emailService: EmailServerService,
    private readonly tokenVersions: TokenVersionService,
  ) {}

  /** Internal updates (login bookkeeping, password reset, admin validation). */
  async updateUser(userId: number, updateUserDto: UpdateUserDto) {
    try {
      const result = await this.userRepository.update(userId, updateUserDto);
      // A new password (reset) revokes the tokens issued before.
      if (updateUserDto.password) {
        await this.tokenVersions.revoke(userId);
      }
      return result;
    } catch (error) {
      this.logger.error(error.message, error.stack);

      if (error.code === 'ER_DUP_ENTRY') {
        throw new ConflictException(
          'Duplicate entry. The value already exists.',
        );
      }

      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An unexpected error occurred while updating the user.',
      );
    }
  }

  /**
   * A user updating their own account. Only name, mail and password can
   * change; any other field is ignored. Changing the password or the mail
   * needs the current password. Changing the mail needs a local password
   * (OIDC accounts are matched by mail) and, when mail is configured, a new
   * confirmation.
   */
  async updateProfile(userId: number, dto: UpdateProfileDto) {
    // The hash is needed to check the current password.
    const user = await this.findOneWithSecrets({ id: userId });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const hasLocalPassword = Boolean(user.password);
    const changes: Partial<User> = {};

    if (dto.name !== undefined && dto.name !== user.name) {
      changes.name = dto.name;
    }

    let mailChanged = false;
    if (dto.mail !== undefined && dto.mail !== user.mail) {
      if (!hasLocalPassword) {
        throw new BadRequestException(
          'The mail of an account managed by the identity provider cannot be changed here.',
        );
      }
      // The mail is the way back into the account (password reset): only
      // someone who knows the current password may move it.
      const isMatch = await bcrypt.compare(
        dto.oldPassword ?? '',
        user.password,
      );
      if (!isMatch) {
        throw new UnauthorizedException(
          'The current password is required to change the mail',
        );
      }
      mailChanged = true;
      changes.mail = dto.mail;
      // Without SMTP no confirmation can be sent: keep the account usable,
      // as on sign-up.
      changes.isEmailConfirmed = !process.env.SMTP_DOMAIN;
    }

    if (dto.newPassword) {
      if (!hasLocalPassword) {
        throw new BadRequestException(
          'This account has no local password to change.',
        );
      }
      const isMatch = await bcrypt.compare(
        dto.oldPassword ?? '',
        user.password,
      );
      if (!isMatch) {
        throw new UnauthorizedException('Old password is incorrect');
      }
      if (dto.confirmPassword !== dto.newPassword) {
        throw new BadRequestException("Passwords don't match");
      }
      assertPasswordPolicy(dto.newPassword, changes.mail ?? user.mail);
      const salt = await bcrypt.genSalt();
      changes.password = await bcrypt.hash(dto.newPassword, salt);
    }

    if (Object.keys(changes).length === 0) {
      return { updated: false, mailConfirmationRequired: false };
    }

    try {
      await this.userRepository.update(userId, changes);
      // A new password or email revokes the tokens issued before.
      if (changes.password || mailChanged) {
        await this.tokenVersions.revoke(userId);
      }
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error.code === 'ER_DUP_ENTRY') {
        throw new ConflictException(
          'Duplicate entry. The value already exists.',
        );
      }
      throw new InternalServerErrorException(
        'An unexpected error occurred while updating the user.',
      );
    }

    const mailConfirmationRequired =
      mailChanged && changes.isEmailConfirmed === false;
    if (mailConfirmationRequired) {
      try {
        await this.emailService.sendConfirmationEmail({
          to: changes.mail,
          purpose: 'emailChange',
          userName: changes.name ?? user.name,
          language: user.preferredLanguage,
        });
      } catch (error) {
        // The mail is changed; the user can ask for a new link from the
        // "not confirmed" screen.
        this.logger.error(error.message, error.stack);
      }
    }
    return { updated: true, mailConfirmationRequired };
  }

  async create(dto: CreateUserDto): Promise<User> {
    try {
      // `dto.password` is already a bcrypt hash here: the password policy
      // is checked on the plain password by the callers
      // (LinkUserGroupService.createUser).
      if ('_isAdmin' in dto || 'admin' in dto) {
        throw new InternalServerErrorException('Admin field cannot be set.');
      }
      const saved = await this.userRepository.save(
        Boolean(process.env.SMTP_DOMAIN)
          ? dto
          : { ...dto, isEmailConfirmed: true },
      );
      // save() echoes back what it stored, hash included: drop the secrets
      // so callers can return the result as is.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { password, resetToken, ...safeUser } = saved as Partial<User>;
      return safeUser as User;
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      if (
        error instanceof UnauthorizedException ||
        error instanceof BadRequestException
      ) {
        this.logger.error(error.message, error.stack);
        throw error;
      }
      if (error instanceof QueryFailedError) {
        this.logger.warn(`Conflict during user creation: ${error.message}`);
        throw new ConflictException('A user with this email already exists.');
      }
      this.logger.error(
        `Unexpected error during user creation: ${error.message}`,
        error.stack,
      );
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An unexpected error occurred while creating the user',
      );
    }
  }

  async findOneByMail(mail: string): Promise<User> {
    try {
      return await this.userRepository.findOneBy({ mail });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new NotFoundException(`User no found ${mail}`);
    }
  }

  /**
   * Same as findOneByMail, plus the password hash and reset token. Only for
   * the code that checks them (login, password reset); never return the
   * result to a client.
   */
  async findOneByMailWithSecrets(mail: string): Promise<User | null> {
    return this.findOneWithSecrets({ mail });
  }

  private findOneWithSecrets(
    where: { id: number } | { mail: string },
  ): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .addSelect(['user.password', 'user.resetToken'])
      .where(where)
      .getOne();
  }

  async findOne(id: number): Promise<User> {
    try {
      return await this.userRepository.findOne({
        where: { id },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new NotFoundException(`User not found :${id}`);
    }
  }

  async validTermsForUser(mail: string): Promise<UpdateResult> {
    try {
      return this.userRepository.update(
        { mail },
        {
          termsValidatedAt: new Date().toISOString(),
        },
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while validating terms :',
        error,
      );
    }
  }

  async markEmailAsConfirmed(mail: string) {
    try {
      return this.userRepository.update(
        { mail },
        {
          isEmailConfirmed: true,
        },
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new NotFoundException(`User no found ${mail}`);
    }
  }

  async getByEmail(mail: string) {
    try {
      return await this.userRepository.findOne({ where: { mail: mail } });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      throw new BadGatewayException(
        `Impossible to update user with mail : ${mail}`,
      );
    }
  }

  async deleteUser(userId: number) {
    try {
      const result = await this.userRepository.delete(userId);
      this.tokenVersions.forget(userId);
      return result;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `An error occurred while deleting user with id : ${userId}: ${error.message}`,
      );
    }
  }

  /**
   * Bookkeeping of a successful login (password or OIDC): last login date and
   * login count, incremented in SQL so concurrent logins are all counted.
   */
  async recordLogin(userId: number): Promise<void> {
    await this.userRepository.update(userId, {
      lastConnectedAt: new Date(),
      loginCounter: () => 'loginCounter + 1',
    });
  }

  async findAllUsers(): Promise<User[]> {
    try {
      return await this.userRepository.find();
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while getting all users',
      );
    }
  }

  /**
   * All users, each with the number of projects, manifests and media they own
   * (projects by `ownerId`, manifests and media by `idCreator`). Admin page only.
   */
  async findAllUsersWithContentCounts(): Promise<UserWithContentCounts[]> {
    try {
      const manager = this.userRepository.manager;
      const countBy = async (
        entity: typeof Project | typeof Manifest | typeof Media,
        column: string,
      ): Promise<Map<number, number>> => {
        const rows: { userId: number | string; count: number | string }[] =
          await manager
            .createQueryBuilder(entity, 'e')
            .select(`e.${column}`, 'userId')
            .addSelect('COUNT(*)', 'count')
            .groupBy(`e.${column}`)
            .getRawMany();
        return new Map(rows.map((r) => [Number(r.userId), Number(r.count)]));
      };
      const [users, projects, manifests, medias] = await Promise.all([
        this.userRepository.find(),
        countBy(Project, 'ownerId'),
        countBy(Manifest, 'idCreator'),
        countBy(Media, 'idCreator'),
      ]);
      return users.map((user) =>
        Object.assign(user, {
          projectCount: projects.get(user.id) ?? 0,
          manifestCount: manifests.get(user.id) ?? 0,
          mediaCount: medias.get(user.id) ?? 0,
        }),
      );
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'an error occurred while getting all users',
      );
    }
  }

  /**
   * The users matching the admin list's search and filter (without paging),
   * with what each one owns, sorted. Ties are ordered by id, so pages are
   * stable.
   */
  private adminUsersQuery(query: AdminUsersQuery) {
    const qb = this.userRepository.createQueryBuilder('u');
    if (query.search) {
      const conditions = ['u.mail LIKE :like', 'u.name LIKE :like'];
      if (/^\d{1,9}$/.test(query.search)) conditions.push('u.id = :id');
      qb.andWhere(`(${conditions.join(' OR ')})`, {
        like: `%${escapeLike(query.search)}%`,
        id: Number(query.search),
      });
    }
    switch (query.filter) {
      case 'admins':
        qb.andWhere('u._isAdmin = :admin', { admin: true });
        break;
      case 'toValidate':
        qb.andWhere(
          '(u.isEmailConfirmed = :confirmed OR u.termsValidatedAt IS NULL)',
          { confirmed: false },
        );
        break;
      case 'neverLoggedIn':
        qb.andWhere('u.lastConnectedAt IS NULL');
        break;
      case 'suspended':
        qb.andWhere('u.suspendedAt IS NOT NULL');
        break;
      case 'inactive':
        qb.andWhere('u.lastConnectedAt < :cutoff', {
          cutoff: new Date(Date.now() - INACTIVE_DAYS * 24 * 60 * 60 * 1000),
        });
        break;
    }
    return qb;
  }

  private withContentCounts(
    qb: ReturnType<UsersService['adminUsersQuery']>,
    query: AdminUsersQuery,
  ) {
    const count =
      (
        entity: typeof Project | typeof Manifest | typeof Media,
        column: string,
      ) =>
      (sub: ReturnType<typeof qb.subQuery>) =>
        sub.select('COUNT(*)').from(entity, 'c').where(`c.${column} = u.id`);
    return qb
      .addSelect(count(Project, 'ownerId'), 'projectCount')
      .addSelect(count(Manifest, 'idCreator'), 'manifestCount')
      .addSelect(count(Media, 'idCreator'), 'mediaCount')
      .orderBy(ADMIN_SORT_EXPRESSIONS[query.sort], query.order)
      .addOrderBy('u.id', 'ASC');
  }

  private async adminUsersRows(
    qb: ReturnType<UsersService['adminUsersQuery']>,
  ): Promise<UserWithContentCounts[]> {
    const { entities, raw } = await qb.getRawAndEntities();
    // No join: one raw row per user, in the same order.
    return entities.map((user, index) =>
      Object.assign(user, {
        projectCount: Number(raw[index].projectCount),
        manifestCount: Number(raw[index].manifestCount),
        mediaCount: Number(raw[index].mediaCount),
      }),
    );
  }

  /** One page of the admin users list, and how many users match. */
  async findAdminUsersPage(query: AdminUsersPageQuery): Promise<{
    items: UserWithContentCounts[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const total = await this.adminUsersQuery(query).getCount();
    const items = await this.adminUsersRows(
      this.withContentCounts(this.adminUsersQuery(query), query)
        .offset((query.page - 1) * query.pageSize)
        .limit(query.pageSize),
    );
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  /**
   * One user for the admin detail page: the account, what it owns (counts),
   * and the latest of each kind. Null when there is no such user.
   */
  async findAdminUserDetail(userId: number): Promise<AdminUserDetail | null> {
    const [user] = await this.adminUsersRows(
      this.withContentCounts(this.userRepository.createQueryBuilder('u'), {
        search: '',
        filter: 'all',
        sort: 'id',
        order: 'ASC',
      }).where('u.id = :userId', { userId }),
    );
    if (!user) return null;
    const manager = this.userRepository.manager;
    const latest = <T>(
      entity: typeof Project | typeof Manifest | typeof Media,
      owner: string,
      created: string,
    ) =>
      manager
        .createQueryBuilder(entity, 'e')
        .select(['e.id', 'e.title', `e.${created}`])
        .where(`e.${owner} = :userId`, { userId })
        .orderBy(`e.${created}`, 'DESC')
        .addOrderBy('e.id', 'DESC')
        .limit(ADMIN_DETAIL_LATEST)
        .getMany() as Promise<T[]>;
    const [projects, manifests, media] = await Promise.all([
      latest<Project>(Project, 'ownerId', 'created_at'),
      latest<Manifest>(Manifest, 'idCreator', 'created_at'),
      latest<Media>(Media, 'idCreator', 'created_at'),
    ]);
    const item = (row: { id: number; title: string; created_at: Date }) => ({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
    });
    return {
      user,
      latestProjects: projects.map(item),
      latestManifests: manifests.map(item),
      latestMedia: media.map(item),
    };
  }

  /**
   * Suspends (true) or reactivates (false) an account. Suspending also
   * revokes its tokens, so open sessions end at once.
   */
  async setSuspended(userId: number, suspended: boolean): Promise<void> {
    await this.userRepository.update(userId, {
      suspendedAt: suspended ? new Date() : null,
    });
    await this.tokenVersions.revoke(userId);
  }

  /** Every user matching the admin list's search and filter, for export. */
  async findAdminUsers(
    query: AdminUsersQuery,
    max: number,
  ): Promise<UserWithContentCounts[]> {
    return this.adminUsersRows(
      this.withContentCounts(this.adminUsersQuery(query), query).limit(max),
    );
  }

  async findAdminUser(adminId: number): Promise<User> {
    try {
      return await this.userRepository.findOne({
        where: { id: adminId, _isAdmin: true },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `no admin found with id : ${adminId}`,
      );
    }
  }

  async updatePreferredLanguage(userId: number, preferredLanguage: Language) {
    try {
      const updateResult = await this.userRepository.update(userId, {
        preferredLanguage,
      });

      if (updateResult.affected === 0) {
        this.logger.warn(`No user found with ID: ${userId}`);
        throw new NotFoundException(`User with ID ${userId} not found`);
      }

      return updateResult;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `error while updating language: ${preferredLanguage}`,
        error.message,
      );
    }
  }
}
