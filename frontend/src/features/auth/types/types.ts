import { z, ZodType } from 'zod';
import { UserGroup } from '../../user-group/types/types.ts';
import { PASSWORD_MINIMUM_LENGTH } from '../../../utils/utils.ts';

export type User = {
  access_token: string;
  id: number;
  mail: string;
  name: string;
  userGroups: UserGroup[];
  _isAdmin: boolean;
  isEmailConfirmed: boolean;
  lastConnectedAt: Date;
  createdAt: Date;
  preferredLanguage: string;
  termsValidatedAt: Date;
  loginCounter: number;
};

export type UpdateUserDto = {
  mail?: string;
  name?: string;
  password?: string;
  newPassword?: string;
};

export type UserResponse = {
  access_token: string;
  user: User;
};

export type RegisterFormData = {
  name: string;
  mail: string;
  password: string;
  confirmPassword: string;
};

export type LoginFormData = {
  mail: string;
  password: string;
};

// Zod 4 replaced required_error / invalid_type_error with a single error
// function, which also receives the issues of chained checks (.email(), ...).
// Only override the type issue so those checks keep their own message.
const typeErrorMessage = (
  issue: { code?: string; input?: unknown },
  requiredMessage: string,
  typeMessage: string,
) => {
  if (issue.code !== 'invalid_type') return undefined;
  return issue.input === undefined ? requiredMessage : typeMessage;
};

export const UserSchema: ZodType<RegisterFormData, RegisterFormData> = z
  .object({
    mail: z
      .string({
        error: (issue) => typeErrorMessage(issue, 'email is required', 'Email must be a string'),
      })
      .email(),
    name: z.string({
      error: (issue) => typeErrorMessage(issue, 'Name is required', 'Name must be a string'),
    }),
    password: z
      .string()
      .min(PASSWORD_MINIMUM_LENGTH, { message: 'Password is too short' }),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const LoginSchema: ZodType<LoginFormData, LoginFormData> = z.object({
  mail: z
    .string({
      error: (issue) => typeErrorMessage(issue, 'email is required', 'Email must be a string'),
    })
    .email(),
  password: z.string(),
});
