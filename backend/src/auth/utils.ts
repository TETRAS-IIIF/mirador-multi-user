export type OpenIDUser = {
  claims: {
    sub: string;
    email: string;
    email_verified?: boolean;
    name?: string;
    preferred_username?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
    locale?: string;
    updated_at?: number;
    [key: string]: any;
  };
  id_token?: string;
  access_token?: string;
  refresh_token?: string;
};
// Note : you need to update also constant in frontend/src/utils/utils.ts
export const PASSWORD_MINIMUM_LENGTH = 8;

export const DEFAULT_JWT_EXPIRES_IN = '24h';
const JWT_EXPIRES_IN_PATTERN = /^[1-9]\d*(ms|s|m|h|d|w|y)?$/;

/**
 * Lifetime of login tokens, from JWT_EXPIRES_IN: a number of seconds
 * (`3600`) or a number with a unit (`ms`, `s`, `m`, `h`, `d`, `w`, `y`, e.g.
 * `8h`). Empty or invalid: 24h.
 */
export function jwtExpiresIn(
  value = process.env.JWT_EXPIRES_IN,
): number | `${number}${'ms' | 's' | 'm' | 'h' | 'd' | 'w' | 'y'}` {
  const raw = (value ?? '').trim();
  if (!JWT_EXPIRES_IN_PATTERN.test(raw)) {
    return DEFAULT_JWT_EXPIRES_IN;
  }
  // jsonwebtoken reads a bare numeric string as milliseconds: pass a number.
  return /^\d+$/.test(raw) ? Number(raw) : (raw as `${number}h`);
}
