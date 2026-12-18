import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';

/**
 * Opens a route (or a whole controller) to people who are not logged in.
 * Every other route needs a valid login: see `LoginRequiredGuard`. The list
 * of public routes is checked by `public-routes.spec.ts`.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);
