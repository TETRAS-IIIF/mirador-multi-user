import { BadRequestException } from '@nestjs/common';

/**
 * Rules applied whenever a password is set or changed (sign-up, account
 * created by an admin, password change, password reset). Login never checks
 * them, so accounts whose password predates the policy keep working.
 *
 * Keep in sync with frontend/src/utils/passwordPolicy.ts.
 */
export const DEFAULT_PASSWORD_MIN_LENGTH = 12;

/** bcrypt ignores everything after the first 72 bytes of a password. */
export const PASSWORD_MAX_BYTES = 72;

/**
 * Minimum number of characters, from `PASSWORD_MIN_LENGTH` (default 12).
 * Invalid values fall back to the default; the value is capped so that it
 * can always be met within the 72-byte limit.
 */
export function passwordMinLength(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.PASSWORD_MIN_LENGTH?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return DEFAULT_PASSWORD_MIN_LENGTH;
  }
  const value = Number(raw);
  if (value < 1) {
    return DEFAULT_PASSWORD_MIN_LENGTH;
  }
  return Math.min(value, PASSWORD_MAX_BYTES);
}

export type PasswordPolicyViolation =
  | 'missing'
  | 'too-short'
  | 'too-long'
  | 'same-as-email';

/** Returns the first rule the password breaks, or null when it is valid. */
export function passwordPolicyViolation(
  password: unknown,
  mail?: string,
  env: NodeJS.ProcessEnv = process.env,
): PasswordPolicyViolation | null {
  if (typeof password !== 'string' || password.length === 0) {
    return 'missing';
  }
  // Characters, not UTF-16 code units: an emoji counts as one.
  if ([...password].length < passwordMinLength(env)) {
    return 'too-short';
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return 'too-long';
  }
  if (
    typeof mail === 'string' &&
    password.trim().toLowerCase() === mail.trim().toLowerCase()
  ) {
    return 'same-as-email';
  }
  return null;
}

/** Throws a 400 explaining the rule when the new password breaks one. */
export function assertPasswordPolicy(
  password: unknown,
  mail?: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const violation = passwordPolicyViolation(password, mail, env);
  switch (violation) {
    case null:
      return;
    case 'missing':
      throw new BadRequestException('password is required');
    case 'too-short':
      throw new BadRequestException(
        `password must be at least ${passwordMinLength(env)} characters`,
      );
    case 'too-long':
      throw new BadRequestException(
        `password must be at most ${PASSWORD_MAX_BYTES} bytes`,
      );
    case 'same-as-email':
      throw new BadRequestException('password must differ from the email');
  }
}
