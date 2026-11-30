import { PartialType } from '@nestjs/mapped-types';
import { IsOptional } from 'class-validator';
import { CreateUserDto } from './create-user.dto';
import { Language } from '../../../utils/email/utils';

export class UpdateUserDto extends PartialType(CreateUserDto) {
  @IsOptional()
  oldPassword?: string;
  @IsOptional()
  newPassword?: string;
  @IsOptional()
  confirmPassword?: string;
  // The fields below are set by the server only: without a validation
  // decorator, the global whitelist drops them from client requests.
  resetToken?: string;
  lastConnectedAt?: Date;
  preferredLanguage?: Language;
  isEmailConfirmed?: boolean;
  termsValidatedAt?: Date;
  loginCounter?: number;
}
