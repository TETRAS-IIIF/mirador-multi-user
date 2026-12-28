import 'reflect-metadata';
import { RequestMethod, Type } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { APP_GUARD } from '@nestjs/core';
import { AppModule } from '../app.module';
import { AuthGuard } from './auth.guard';
import { LoginRequiredGuard } from './login-required.guard';
import { IS_PUBLIC } from './public.decorator';

/** Every controller reachable from a module, through its imports. */
const controllersOf = (root: any, seen = new Set<any>()): Type[] => {
  const module = root?.forwardRef?.() ?? root?.module ?? root;
  if (typeof module !== 'function' || seen.has(module)) {
    return [];
  }
  seen.add(module);
  const read = (key: string) => Reflect.getMetadata(key, module) ?? [];
  return [
    ...read(MODULE_METADATA.CONTROLLERS),
    ...read(MODULE_METADATA.IMPORTS).flatMap((m: any) =>
      controllersOf(m, seen),
    ),
  ];
};

const routes = [...new Set(controllersOf(AppModule))].flatMap((controller) =>
  Object.getOwnPropertyNames(controller.prototype)
    .map((name) => controller.prototype[name])
    .filter((handler) => Reflect.hasMetadata(METHOD_METADATA, handler ?? {}))
    .map((handler) => {
      const has = (key: string, test: (value: any) => boolean) =>
        [handler, controller].some((target) =>
          test(Reflect.getMetadata(key, target)),
        );
      const path = [controller, handler]
        .map((target) => Reflect.getMetadata(PATH_METADATA, target))
        .map((part) => String(part).replace(/^\/|\/$/g, ''))
        .filter(Boolean)
        .join('/');
      return {
        name: `${RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler)]} /${path}`,
        isPublic: has(IS_PUBLIC, Boolean),
        hasAuthGuard: has(GUARDS_METADATA, (g) => g?.includes(AuthGuard)),
      };
    }),
);

describe('routes open without a login', () => {
  // Adding a line here opens a route to anyone on the internet.
  it('are exactly these', () => {
    expect(
      routes
        .filter((route) => route.isPublic)
        .map((route) => route.name)
        .sort(),
    ).toEqual([
      'GET /',
      'GET /auth/oidc/login',
      'GET /explore',
      'GET /internal/media-access',
      'GET /link-user-group/resend-confirmation-link/:email/:language',
      'GET /settings',
      'GET /snapshots/:hash',
      'GET /snapshots/:hash/thumbnail',
      'POST /auth/forgot-password',
      'POST /auth/impersonate/callback',
      'POST /auth/login',
      'POST /auth/openid-exchange',
      'POST /auth/reset-password',
      'POST /billing/webhook',
      'POST /email-confirmation/confirm',
      'POST /link-user-group/resend-confirmation-link',
      'POST /link-user-group/user',
      'POST /snapshots/:hash/report',
    ]);
  });

  it('do not ask for a login as well', () => {
    expect(routes.filter((r) => r.isPublic && r.hasAuthGuard)).toEqual([]);
  });

  it('all the others go through the global guard', () => {
    expect(routes.length).toBeGreaterThan(100);
    expect(Reflect.getMetadata('providers', AppModule)).toContainEqual({
      provide: APP_GUARD,
      useClass: LoginRequiredGuard,
    });
  });
});
