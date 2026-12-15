import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Impersonation } from './entities/impersonation.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { UsersService } from '../BaseEntities/users/users.service';
import { v4 as uuidv4 } from 'uuid';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { JwtService } from '@nestjs/jwt';
import { ImpersonateDto } from './dto/impersonateDto';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';
import { IMPERSONATED_BY_CLAIM } from './impersonation.constants';

@Injectable()
export class ImpersonationService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(Impersonation)
    private readonly impersonationRepository: Repository<Impersonation>,
    private readonly userService: UsersService,
    private readonly jwtService: JwtService,
    private readonly settingsService: SettingsService,
  ) {}

  private buildOidcLogoutUrl(token: string, targetUserId: number): string {
    const clientId = process.env.OIDC_CLIENT_ID;
    const frontendUrl = process.env.FRONTEND_URL;
    const callbackUrl = `${frontendUrl}/impersonate?token=${token}&userId=${targetUserId}`;
    const encodedCallbackUrl = encodeURIComponent(callbackUrl);

    return `${process.env.OIDC_ISSUER}/protocol/openid-connect/logout?client_id=${clientId}&post_logout_redirect_uri=${encodedCallbackUrl}`;
  }

  async initiateImpersonation(
    adminUserId: number,
    userId: number,
  ): Promise<{ oidcLogoutUrl?: string; access_token?: string }> {
    try {
      const targetId = Number(userId);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        throw new BadRequestException('targetUserId is required');
      }

      const adminUser = await this.userService.findAdminUser(adminUserId);
      if (!adminUser) {
        throw new ForbiddenException(
          'Only admin users can create impersonation tokens',
        );
      }

      const user = await this.userService.findOne(targetId);
      if (!user) {
        throw new NotFoundException('User not found');
      }
      if (user.suspendedAt) {
        throw new ConflictException('This account is suspended');
      }

      const token = uuidv4();
      const exchangeBefore = new Date(Date.now() + 20 * 60 * 1000);

      const impersonation = this.impersonationRepository.create({
        adminUser,
        user,
        token,
        exchangeBefore,
        used: false,
      });

      await this.impersonationRepository.save(impersonation);

      const isOidcEnabled =
        (await this.settingsService.get(SettingKeys.OPENID_CONNECTION)) ===
        'true';

      if (!isOidcEnabled) {
        return await this.impersonateUserData({
          token,
          userId: targetId,
        } as ImpersonateDto);
      }

      const oidcLogoutUrl = this.buildOidcLogoutUrl(token, targetId);

      return { oidcLogoutUrl };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while creating impersonation',
      );
    }
  }

  /**
   * Marks an impersonation token as used and returns its record, with the
   * target user and the admin who created it.
   *
   * The token is consumed by a single conditional UPDATE (`used = false` and
   * not expired): when two requests race for the same token, only the one
   * whose UPDATE changes the row wins, the other gets a 401.
   */
  async consumeToken(token: string): Promise<Impersonation> {
    if (typeof token !== 'string' || token.length === 0) {
      throw new BadRequestException('Impersonation token is required');
    }

    const result = await this.impersonationRepository.update(
      { token, used: false, exchangeBefore: MoreThan(new Date()) },
      { used: true },
    );
    if (!result.affected) {
      throw new UnauthorizedException(
        'Impersonation token is invalid, expired or already used',
      );
    }

    const impersonation = await this.impersonationRepository.findOne({
      where: { token },
      relations: { user: true, adminUser: true },
    });
    if (!impersonation?.user || !impersonation.adminUser) {
      throw new UnauthorizedException('Impersonation token is invalid');
    }
    return impersonation;
  }

  /**
   * Exchanges a single-use impersonation token for a JWT of the target user.
   * The JWT carries the admin's id in the `impersonatedBy` claim.
   */
  async impersonateUserData(
    impersonateDto: ImpersonateDto,
  ): Promise<{ access_token: string }> {
    try {
      const impersonation = await this.consumeToken(impersonateDto?.token);
      const { user, adminUser } = impersonation;

      this.logger.log(
        `Impersonation started: admin user ${adminUser.id} acts as user ${user.id} at ${new Date().toISOString()}, impersonation ${impersonation.id}`,
      );

      const payload = {
        sub: user.id,
        user: user.name,
        isEmailConfirmed: user.isEmailConfirmed,
        termsValidatedAt: user.termsValidatedAt,
        [IMPERSONATED_BY_CLAIM]: adminUser.id,
        tv: user.tokenVersion ?? 0,
      };

      return {
        access_token: await this.jwtService.signAsync(payload),
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        'An error occurred while impersonating the user',
      );
    }
  }
}
