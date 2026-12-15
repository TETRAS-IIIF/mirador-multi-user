import { SetMetadata } from '@nestjs/common';

export const API_TOKEN_ACCESS = 'apiTokenAccess';

/**
 * Lets personal access tokens call the routes of this controller (or this
 * route). Routes without it refuse them: account, admin, settings,
 * impersonation and token routes stay reserved to a logged-in session.
 */
export const ApiTokenAccess = () => SetMetadata(API_TOKEN_ACCESS, true);

/** Refuses personal access tokens on one route of an `@ApiTokenAccess()` controller. */
export const NoApiToken = () => SetMetadata(API_TOKEN_ACCESS, false);
