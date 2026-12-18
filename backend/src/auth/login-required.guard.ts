import { ExecutionContext, Injectable } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from './auth.guard';
import { IS_PUBLIC } from './public.decorator';

/**
 * Global guard: a route needs a login unless it says `@Public()`, so a
 * forgotten `@UseGuards(AuthGuard)` gives a 401 instead of an open route.
 * Routes that declare `AuthGuard` are left to it, to check the login once.
 */
@Injectable()
export class LoginRequiredGuard extends AuthGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = targets.some((target) =>
      Reflect.getMetadata(IS_PUBLIC, target),
    );
    const hasAuthGuard = targets.some((target) =>
      (Reflect.getMetadata(GUARDS_METADATA, target) ?? []).includes(AuthGuard),
    );
    return isPublic || hasAuthGuard || super.canActivate(context);
  }
}
