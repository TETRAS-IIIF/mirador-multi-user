import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PASSWORD_MIN_LENGTH,
  getPasswordMinLength,
  passwordPolicyError,
} from './passwordPolicy.ts';
import { makeUserSchema } from '../features/auth/types/types.ts';

const settingsWith = (value?: string) => ({
  mutableSettings: [],
  unMutableSettings: value === undefined ? [] : [['PASSWORD_MIN_LENGTH', value]],
}) as any;

describe('getPasswordMinLength', () => {
  it('reads the value published by the backend', () => {
    expect(getPasswordMinLength(settingsWith('16'))).toBe(16);
  });

  it('falls back to 12', () => {
    expect(DEFAULT_PASSWORD_MIN_LENGTH).toBe(12);
    expect(getPasswordMinLength(undefined)).toBe(12);
    expect(getPasswordMinLength(settingsWith())).toBe(12);
    expect(getPasswordMinLength(settingsWith('abc'))).toBe(12);
  });
});

describe('passwordPolicyError', () => {
  it('accepts a valid password', () => {
    expect(passwordPolicyError('twelve-chars', 12, 'a@b.c')).toBeNull();
  });

  it('refuses a short password', () => {
    expect(passwordPolicyError('eleven-char', 12)).toBe('passwordTooShort');
  });

  it('refuses more than 72 UTF-8 bytes', () => {
    expect(passwordPolicyError('a'.repeat(72), 12)).toBeNull();
    expect(passwordPolicyError('é'.repeat(37), 12)).toBe('passwordTooLong');
  });

  it('refuses the email, whatever the case', () => {
    expect(
      passwordPolicyError('Someone@Example.org', 12, 'someone@example.org'),
    ).toBe('passwordSameAsEmail');
  });
});

describe('makeUserSchema', () => {
  const base = { mail: 'new.user@example.org', name: 'new' };

  it('reports the policy error on the password field', () => {
    const result = makeUserSchema(12).safeParse({
      ...base,
      password: 'short',
      confirmPassword: 'short',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ['password'],
      message: 'passwordTooShort',
    });
  });

  it('accepts matching valid passwords', () => {
    expect(
      makeUserSchema(12).safeParse({
        ...base,
        password: 'a long password',
        confirmPassword: 'a long password',
      }).success,
    ).toBe(true);
  });

  it('reports a mismatch on the confirmation field', () => {
    const result = makeUserSchema(12).safeParse({
      ...base,
      password: 'a long password',
      confirmPassword: 'another one!!',
    });
    expect(result.error?.issues[0].path).toEqual(['confirmPassword']);
  });
});
