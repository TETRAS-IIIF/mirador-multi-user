import { BadRequestException } from '@nestjs/common';
import {
  assertPasswordPolicy,
  DEFAULT_PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_BYTES,
  passwordMinLength,
  passwordPolicyViolation,
} from './password-policy';

describe('password policy', () => {
  describe('passwordMinLength', () => {
    it('defaults to 12', () => {
      expect(DEFAULT_PASSWORD_MIN_LENGTH).toBe(12);
      expect(passwordMinLength({})).toBe(12);
    });

    it('reads PASSWORD_MIN_LENGTH', () => {
      expect(passwordMinLength({ PASSWORD_MIN_LENGTH: '16' })).toBe(16);
      expect(passwordMinLength({ PASSWORD_MIN_LENGTH: ' 8 ' })).toBe(8);
    });

    it.each(['', 'abc', '-3', '0', '1.5'])(
      'falls back to the default for %p',
      (value) => {
        expect(passwordMinLength({ PASSWORD_MIN_LENGTH: value })).toBe(12);
      },
    );

    it('is capped at the bcrypt limit', () => {
      expect(passwordMinLength({ PASSWORD_MIN_LENGTH: '500' })).toBe(
        PASSWORD_MAX_BYTES,
      );
    });
  });

  describe('passwordPolicyViolation', () => {
    const env = {};

    it('accepts a 12-character password', () => {
      expect(passwordPolicyViolation('abcdefghijkl', 'a@b.c', env)).toBeNull();
    });

    it.each([[''], [undefined], [null], [42]])(
      'refuses a missing password (%p)',
      (password) => {
        expect(passwordPolicyViolation(password, undefined, env)).toBe(
          'missing',
        );
      },
    );

    it('refuses 11 characters', () => {
      expect(passwordPolicyViolation('abcdefghijk', undefined, env)).toBe(
        'too-short',
      );
    });

    it('counts characters, not UTF-16 units', () => {
      // 11 emoji are 22 UTF-16 units but only 11 characters.
      expect(passwordPolicyViolation('😀'.repeat(11), undefined, env)).toBe(
        'too-short',
      );
    });

    it('accepts exactly 72 bytes and refuses 73', () => {
      expect(
        passwordPolicyViolation('a'.repeat(72), undefined, env),
      ).toBeNull();
      expect(passwordPolicyViolation('a'.repeat(73), undefined, env)).toBe(
        'too-long',
      );
    });

    it('measures the limit in UTF-8 bytes', () => {
      // 19 four-byte characters = 76 bytes.
      expect(passwordPolicyViolation('😀'.repeat(19), undefined, env)).toBe(
        'too-long',
      );
    });

    it('refuses the email as password, whatever the case', () => {
      expect(
        passwordPolicyViolation(
          'Alice.Long@Example.org',
          'alice.long@example.org',
          env,
        ),
      ).toBe('same-as-email');
    });

    it('follows PASSWORD_MIN_LENGTH', () => {
      expect(
        passwordPolicyViolation('abcdefgh', undefined, {
          PASSWORD_MIN_LENGTH: '8',
        }),
      ).toBeNull();
    });
  });

  describe('assertPasswordPolicy', () => {
    it('throws a 400 naming the rule', () => {
      expect(() => assertPasswordPolicy('short', undefined, {})).toThrow(
        new BadRequestException('password must be at least 12 characters'),
      );
      expect(() => assertPasswordPolicy('a'.repeat(80), undefined, {})).toThrow(
        'password must be at most 72 bytes',
      );
      expect(() =>
        assertPasswordPolicy('someone@example.org', 'someone@example.org', {}),
      ).toThrow('password must differ from the email');
    });

    it('passes a valid password', () => {
      expect(() =>
        assertPasswordPolicy('a long enough password', 'a@b.c', {}),
      ).not.toThrow();
    });
  });
});
