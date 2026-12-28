import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { Reflector } from '@nestjs/core';
import { ActionType } from '../enum/actions';
import { ErrorCode } from '../utils/error.code';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';
import { PlansService } from '../plans/plans.service';
import { TokenVersionService } from '../token-version/token-version.service';
import { ApiTokenService } from '../api-token/api-token.service';
import {
  API_TOKEN_PREFIX,
  ApiTokenScope,
} from '../api-token/api-token.constants';
import { API_TOKEN_ACCESS } from '../api-token/api-token.decorators';

const READ_METHODS = ['GET', 'HEAD'];

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    // Optional only so that controller unit tests can build the guard
    // without it; a guard that runs without it refuses every request.
    @Optional()
    private readonly tokenVersions?: TokenVersionService,
    @Optional()
    private readonly subscriptionCheck?: SubscriptionCheckService,
    // Without it, personal access tokens are refused.
    @Optional()
    private readonly apiTokens?: ApiTokenService,
    @Optional()
    private readonly plans?: PlansService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const action = this.reflector.get<ActionType>(
      'action',
      context.getHandler(),
    );

    const token = this.extractTokenFromHeader(request);
    if (!token) {
      throw new UnauthorizedException();
    }
    if (token.startsWith(API_TOKEN_PREFIX)) {
      await this.checkApiToken(context, request, token);
      request.metadata = { action };
      return true;
    }
    try {
      const payload = await this.jwtService.verifyAsync(token, {
        secret: process.env.JWT_SECRET,
      });

      if (!payload.isEmailConfirmed) {
        throw new ForbiddenException({
          message: 'Email address is not confirmed.',
          code: ErrorCode.EMAIL_NOT_CONFIRMED,
        });
      }

      // Revoked token, deleted or unconfirmed user (cached user lookup).
      if (!this.tokenVersions) {
        throw new ServiceUnavailableException('Token check unavailable');
      }
      await this.tokenVersions.checkToken(payload);
      await this.subscriptionCheck?.checkToken(payload);

      request['user'] = payload;
      request.metadata = { action };
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof ServiceUnavailableException ||
        SubscriptionCheckService.isSubscriptionError(error)
      ) {
        throw error as HttpException;
      }
      throw new UnauthorizedException();
    }
    return true;
  }

  /**
   * A personal access token: valid, allowed on this route
   * (`@ApiTokenAccess()`), and within its scope. Never revoked by a password
   * change or "log out everywhere": only by deleting it (or the account).
   */
  private async checkApiToken(
    context: ExecutionContext,
    request: Request & { user?: unknown },
    token: string,
  ): Promise<void> {
    if (!this.apiTokens) {
      throw new UnauthorizedException();
    }
    let found: Awaited<ReturnType<ApiTokenService['authenticate']>>;
    try {
      found = await this.apiTokens.authenticate(token);
    } catch {
      throw new ServiceUnavailableException('Token check unavailable');
    }
    if (!found) {
      throw new UnauthorizedException();
    }
    // Suspending revokes the login tokens, not these: refused here instead,
    // and usable again once the account is reactivated.
    if (found.owner.suspendedAt) {
      throw new ForbiddenException({
        message: 'This account is suspended',
        code: ErrorCode.ACCOUNT_SUSPENDED,
      });
    }
    const allowed = this.reflector.getAllAndOverride<boolean | undefined>(
      API_TOKEN_ACCESS,
      [context.getHandler(), context.getClass()],
    );
    if (allowed !== true) {
      throw new ForbiddenException({
        message: 'API tokens cannot be used for this action.',
        code: ErrorCode.API_TOKEN_NOT_ALLOWED,
      });
    }
    const { apiToken, owner } = found;
    if (
      apiToken.scope !== ApiTokenScope.WRITE &&
      !READ_METHODS.includes(request.method?.toUpperCase())
    ) {
      throw new ForbiddenException({
        message: 'This API token is read-only.',
        code: ErrorCode.API_TOKEN_READ_ONLY,
      });
    }
    if (!owner.isEmailConfirmed) {
      throw new ForbiddenException({
        message: 'Email address is not confirmed.',
        code: ErrorCode.EMAIL_NOT_CONFIRMED,
      });
    }
    // Same subscription rule as at login: admins are not checked.
    if (this.subscriptionCheck?.isEnabled() && !owner._isAdmin) {
      await this.subscriptionCheck.checkToken({
        email: owner.mail,
        subscriptionCheck: true,
      });
    }
    await this.plans?.assertApiAccess(owner);
    request.user = {
      sub: owner.id,
      user: owner.name,
      isEmailConfirmed: true,
      termsValidatedAt: owner.termsValidatedAt,
      apiTokenId: apiToken.id,
      apiTokenScope: apiToken.scope,
    };
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
