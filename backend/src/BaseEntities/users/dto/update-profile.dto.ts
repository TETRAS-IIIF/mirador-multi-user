import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * What a user may change on their own account (settings page, PATCH /users/update).
 * Empty password fields mean "keep the current password".
 */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  mail?: string;

  @IsOptional()
  @IsString()
  oldPassword?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  newPassword?: string;

  @IsOptional()
  @IsString()
  confirmPassword?: string;
}
