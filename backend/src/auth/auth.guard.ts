import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { Reflector } from '@nestjs/core';
import { ActionType } from '../enum/actions';
import { ErrorCode } from '../utils/error.code';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    @Optional()
    private readonly subscriptionCheck?: SubscriptionCheckService,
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

      await this.subscriptionCheck?.checkToken(payload);

      request['user'] = payload;
      request.metadata = { action };
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        SubscriptionCheckService.isSubscriptionError(error)
      ) {
        throw error as HttpException;
      }
      throw new UnauthorizedException();
    }
    return true;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
