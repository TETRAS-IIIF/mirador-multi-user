import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ForbidImpersonationGuard } from './forbid-impersonation.guard';

const contextFor = (user: unknown) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('ForbidImpersonationGuard', () => {
  const guard = new ForbidImpersonationGuard();

  it('lets a normal session through', () => {
    expect(guard.canActivate(contextFor({ sub: 1 }))).toBe(true);
  });

  it('refuses a session that carries the impersonatedBy claim', () => {
    expect(() =>
      guard.canActivate(contextFor({ sub: 2, impersonatedBy: 1 })),
    ).toThrow(ForbiddenException);
  });
});
