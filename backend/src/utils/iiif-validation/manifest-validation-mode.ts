import { BadRequestException } from '@nestjs/common';
import {
  ManifestValidation,
  validateManifest,
  validateManifestText,
} from './manifest-validator';

/**
 * What MMU does with a manifest it stores (creation, upload, JSON edit),
 * from MANIFEST_VALIDATION:
 * - `off`: no check, as before;
 * - `warn` (default): saved as before, the problems are returned;
 * - `reject`: refused (400) when there is an error; saved with the
 *   warnings otherwise.
 * Linked manifests and reads are never checked.
 */
export type ManifestValidationMode = 'off' | 'warn' | 'reject';

export const MANIFEST_VALIDATION_MODES: readonly ManifestValidationMode[] = [
  'off',
  'warn',
  'reject',
];

export const DEFAULT_MANIFEST_VALIDATION_MODE: ManifestValidationMode = 'warn';

/** Mode of a MANIFEST_VALIDATION value; null when it is not one. */
export function parseManifestValidationMode(
  value: string | undefined,
): ManifestValidationMode | null {
  const mode = (value ?? '').trim().toLowerCase();
  if (mode === '') return DEFAULT_MANIFEST_VALIDATION_MODE;
  return (MANIFEST_VALIDATION_MODES as readonly string[]).includes(mode)
    ? (mode as ManifestValidationMode)
    : null;
}

/** Current mode; an unknown value counts as the default. */
export function manifestValidationMode(
  env: Record<string, string | undefined> = process.env,
): ManifestValidationMode {
  return (
    parseManifestValidationMode(env.MANIFEST_VALIDATION) ??
    DEFAULT_MANIFEST_VALIDATION_MODE
  );
}

/**
 * Checks a manifest about to be stored. Returns the result to send back
 * (undefined when the check is off); throws a 400 carrying the same result
 * in `reject` mode when the manifest has an error.
 */
export function checkManifestBeforeSave(
  json: unknown,
  mode: ManifestValidationMode = manifestValidationMode(),
): ManifestValidation | undefined {
  if (mode === 'off') return undefined;
  return applyMode(validateManifest(json), mode);
}

/**
 * Same as checkManifestBeforeSave for a stored file (upload): the text is
 * read only when the check is on; invalid JSON is an error.
 */
export function checkManifestFileBeforeSave(
  readText: () => string,
  mode: ManifestValidationMode = manifestValidationMode(),
): ManifestValidation | undefined {
  if (mode === 'off') return undefined;
  return applyMode(validateManifestText(readText()), mode);
}

function applyMode(
  validation: ManifestValidation,
  mode: ManifestValidationMode,
): ManifestValidation {
  if (mode === 'reject' && !validation.valid) {
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message: rejectionMessage(validation),
      validation,
    });
  }
  return validation;
}

function rejectionMessage(validation: ManifestValidation): string {
  const errors = validation.issues.filter((i) => i.severity === 'error');
  const [first] = errors;
  const more =
    errors.length > 1 ? ` (and ${errors.length - 1} more errors)` : '';
  return `The manifest is not valid IIIF: ${first.message}${more}`;
}
