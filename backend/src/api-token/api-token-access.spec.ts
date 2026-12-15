import { Reflector } from '@nestjs/core';
import { API_TOKEN_ACCESS } from './api-token.decorators';
import { ApiTokenController } from './api-token.controller';
import { AuthController } from '../auth/auth.controller';
import { UsersController } from '../BaseEntities/users/users.controller';
import { UserUsageController } from '../BaseEntities/users/user-usage.controller';
import { LoginHistoryController } from '../login-history/login-history.controller';
import { DataExportController } from '../data-export/data-export.controller';
import { UserManagementController } from '../user-management/user-management.controller';
import { SettingsController } from '../BaseEntities/setting/setting.controller';
import { ImpersonationController } from '../impersonation/impersonation.controller';
import { EmailServerController } from '../utils/email/email.controller';
import { LinkUserGroupController } from '../LinkModules/link-user-group/link-user-group.controller';
import { ProjectController } from '../BaseEntities/project/project.controller';
import { LinkGroupProjectController } from '../LinkModules/link-group-project/link-group-project.controller';
import { AnnotationPageController } from '../BaseEntities/annotation-page/annotation-page.controller';

type Ctor = { prototype: object; name: string };

/** Whether a personal access token may call this handler. */
const opened = (controller: Ctor, handler: string) =>
  new Reflector().getAllAndOverride<boolean | undefined>(API_TOKEN_ACCESS, [
    controller.prototype[handler],
    controller,
  ]) === true;

const handlers = (controller: Ctor) =>
  Object.getOwnPropertyNames(controller.prototype).filter(
    (name) =>
      name !== 'constructor' &&
      typeof controller.prototype[name] === 'function' &&
      Reflect.getMetadata('path', controller.prototype[name]) !== undefined,
  );

describe('routes opened to personal access tokens', () => {
  it.each([
    ApiTokenController,
    UsersController,
    UserUsageController,
    LoginHistoryController,
    DataExportController,
    UserManagementController,
    SettingsController,
    ImpersonationController,
    EmailServerController,
  ])('keeps every route of %p to logged-in sessions', (controller) => {
    const routes = handlers(controller);
    expect(routes.length).toBeGreaterThan(0);
    for (const handler of routes) {
      expect([handler, opened(controller, handler)]).toEqual([handler, false]);
    }
  });

  it('opens only the profile among the auth routes', () => {
    const open = handlers(AuthController).filter((h) =>
      opened(AuthController, h),
    );
    expect(open).toEqual(['getProfile']);
  });

  it('keeps the admin and account routes of the user links closed', () => {
    for (const handler of [
      'getAllUsers',
      'validateUserAccount',
      'updateUserLanguage',
    ]) {
      expect(opened(LinkUserGroupController, handler)).toBe(false);
    }
    expect(opened(LinkUserGroupController, 'getAllUsersForGroup')).toBe(true);
  });

  it.each([
    ProjectController,
    LinkGroupProjectController,
    AnnotationPageController,
  ])('opens the content routes of %p', (controller) => {
    for (const handler of handlers(controller)) {
      expect([handler, opened(controller, handler)]).toEqual([handler, true]);
    }
  });
});
