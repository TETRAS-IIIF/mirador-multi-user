import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * Body of the public sign-up route. Only these fields are read: every other
 * user column (email confirmation, admin flag, terms, counters...) is set by
 * the server.
 */
export class SignUpDto {
  @IsEmail()
  mail: string;

  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsString()
  password: string;

  /** Browser language; anything other than a supported language falls back to English. */
  @IsOptional()
  @IsString()
  preferredLanguage?: string;
}
