import { ValidationPipeOptions } from '@nestjs/common';

/**
 * Options of the global ValidationPipe (main.ts, and the e2e tests).
 *
 * `whitelist` drops every body property that has no class-validator
 * decorator on the DTO, so a client can't set columns the route doesn't
 * expect (owner, file path, flags...). Free JSON (IIIF manifests, annotation
 * pages, Mirador workspaces) is decorated with @Allow()/@IsObject(): nested
 * keys of such values are kept as sent.
 *
 * Bodies typed `any`, an interface or an inline type are not validated at all
 * (Nest skips them): give the route a DTO class to filter it.
 *
 * `transform` stays off: it would turn every `@Param() x: number` into a
 * number (NaN for non-numeric input), changing comparisons and queries in
 * many handlers. Whitelisting works without it.
 */
export const globalValidationPipeOptions: ValidationPipeOptions = {
  whitelist: true,
};
