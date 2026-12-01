import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { IMPERSONATED_BY_CLAIM } from '../impersonation/impersonation.constants';

/**
 * Refuses the request when its JWT comes from an impersonation (it carries
 * the `impersonatedBy` claim). Use after `AuthGuard`, which sets
 * `request.user`: `@UseGuards(AuthGuard, ForbidImpersonationGuard)`.
 */
@Injectable()
export class ForbidImpersonationGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (request.user?.[IMPERSONATED_BY_CLAIM] != null) {
      throw new ForbiddenException(
        'This action is not allowed while impersonating a user',
      );
    }
    return true;
  }
}
