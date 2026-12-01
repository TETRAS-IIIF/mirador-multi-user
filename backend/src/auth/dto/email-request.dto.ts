import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Body of `POST /auth/forgot-password`. */
export class ForgotPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  email: string;
}

/** Body of `POST /link-user-group/resend-confirmation-link`. */
export class ResendConfirmationLinkDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  email: string;

  /** Language of the mail; anything unsupported falls back to English. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;
}

/** Same answer whether or not an account exists for the address. */
export const NEUTRAL_EMAIL_ANSWER = {
  message:
    'If an account exists for this email address, an email has been sent.',
};
