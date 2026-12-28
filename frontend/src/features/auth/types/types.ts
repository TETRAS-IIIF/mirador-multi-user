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
  /** Set by the admin users list only: what the user owns. */
  /** Set while an admin has suspended the account. */
  suspendedAt?: string | null;
  projectCount?: number;
  manifestCount?: number;
  mediaCount?: number;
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

/**
 * Sign-up / account creation form. `translate` turns a policy error key into
 * the message shown under the field.
 */
export const makeUserSchema = (
  minLength: number = DEFAULT_PASSWORD_MIN_LENGTH,
  translate: (key: string, options?: Record<string, unknown>) => string = (
    key,
  ) => key,
): ZodType<RegisterFormData, RegisterFormData> =>
  z
    .object({
      mail: z
        .string({
          error: (issue) => typeErrorMessage(issue, 'email is required', 'Email must be a string'),
        })
        .email(),
      name: z.string({
        error: (issue) => typeErrorMessage(issue, 'Name is required', 'Name must be a string'),
      }),
      password: z.string(),
      confirmPassword: z.string(),
    })
    .superRefine((data, ctx) => {
      const error = passwordPolicyError(data.password, minLength, data.mail);
      if (error) {
        ctx.addIssue({
          code: 'custom',
          message: translate(error, { min: minLength }),
          path: ['password'],
        });
      }
      if (data.password !== data.confirmPassword) {
        ctx.addIssue({
          code: 'custom',
          message: translate('passwordMismatch'),
          path: ['confirmPassword'],
        });
      }
    });

export const UserSchema = makeUserSchema();

export const LoginSchema: ZodType<LoginFormData, LoginFormData> = z.object({
  mail: z
    .string({
      error: (issue) => typeErrorMessage(issue, 'email is required', 'Email must be a string'),
    })
    .email(),
  password: z.string(),
});
