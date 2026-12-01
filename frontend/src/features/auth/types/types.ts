import { z, ZodType } from 'zod';
import { UserGroup } from '../../user-group/types/types.ts';
import {
  DEFAULT_PASSWORD_MIN_LENGTH,
  passwordPolicyError,
} from '../../../utils/passwordPolicy.ts';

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
  oldPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
};

export type UpdateUserResponse = {
  updated: boolean;
  mailConfirmationRequired: boolean;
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

/**
 * Sign-up / account creation form. `translate` turns a policy error key into
 * the message shown under the field.
 */
export const makeUserSchema = (
  minLength: number = DEFAULT_PASSWORD_MIN_LENGTH,
  translate: (key: string, options?: Record<string, unknown>) => string = (
    key,
  ) => key,
): ZodType<RegisterFormData> =>
  z
    .object({
      mail: z
        .string({
          required_error: 'email is required',
          invalid_type_error: 'Email must be a string',
        })
        .email(),
      name: z.string({
        required_error: 'Name is required',
        invalid_type_error: 'Name must be a string',
      }),
      password: z.string(),
      confirmPassword: z.string(),
    })
    .superRefine((data, ctx) => {
      const error = passwordPolicyError(data.password, minLength, data.mail);
      if (error) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: translate(error, { min: minLength }),
          path: ['password'],
        });
      }
      if (data.password !== data.confirmPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: translate('passwordMismatch'),
          path: ['confirmPassword'],
        });
      }
    });

export const UserSchema = makeUserSchema();

export const LoginSchema: ZodType<LoginFormData> = z.object({
  mail: z
    .string({
      required_error: 'email is required',
      invalid_type_error: 'Email must be a string',
    })
    .email(),
  password: z.string(),
});
