import { Language } from '../../../utils/email/utils';

/**
 * Fields the backend itself may change on a user (login bookkeeping, password
 * reset, admin validation). Not exposed to clients: a user updating their own
 * profile goes through UpdateProfileDto.
 */
export class UpdateUserDto {
  /** Already hashed. */
  password?: string;
  resetToken?: string | null;
  lastConnectedAt?: Date;
  preferredLanguage?: Language;
  isEmailConfirmed?: boolean;
  termsValidatedAt?: Date;
  loginCounter?: number;
}
