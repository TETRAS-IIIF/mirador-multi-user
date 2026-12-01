import { Settings } from '../features/admin/types/type.ts';
import { getSettingValue, SettingKeys } from './utils.ts';
import { useAdminSettings } from './customHooks/useAdminSettings.ts';

/**
 * Rules for a new password, checked again by the backend
 * (backend/src/auth/password-policy.ts). Login does not check them.
 */
export const DEFAULT_PASSWORD_MIN_LENGTH = 12;

/** bcrypt ignores everything after the first 72 bytes of a password. */
export const PASSWORD_MAX_BYTES = 72;

/** Minimum length published by the backend (`PASSWORD_MIN_LENGTH`). */
export const getPasswordMinLength = (settings: Settings | undefined) => {
  const value = Number(
    getSettingValue(SettingKeys.PASSWORD_MIN_LENGTH, settings),
  );
  return Number.isInteger(value) && value > 0
    ? value
    : DEFAULT_PASSWORD_MIN_LENGTH;
};

export const usePasswordMinLength = () => {
  const { data: settings } = useAdminSettings();
  return getPasswordMinLength(settings);
};

/**
 * Translation key of the first rule the password breaks, or null.
 * Keys: passwordTooShort ({{min}}), passwordTooLong, passwordSameAsEmail.
 */
export const passwordPolicyError = (
  password: string,
  minLength: number,
  mail?: string,
): 'passwordTooShort' | 'passwordTooLong' | 'passwordSameAsEmail' | null => {
  if ([...password].length < minLength) return 'passwordTooShort';
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return 'passwordTooLong';
  }
  if (mail && password.trim().toLowerCase() === mail.trim().toLowerCase()) {
    return 'passwordSameAsEmail';
  }
  return null;
};
