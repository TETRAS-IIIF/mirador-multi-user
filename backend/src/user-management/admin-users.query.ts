import { BadRequestException } from '@nestjs/common';

/** Columns the admin users list can be sorted by. */
export const ADMIN_USER_SORTS = [
  'id',
  'mail',
  'name',
  'isAdmin',
  'isEmailConfirmed',
  'termsValidatedAt',
  'createdAt',
  'lastConnectedAt',
  'loginCounter',
  'projectCount',
  'manifestCount',
  'mediaCount',
] as const;
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number];

/** Quick filters of the admin users list. */
export const ADMIN_USER_FILTERS = [
  'all',
  'admins',
  /** Mail not confirmed or terms of use not accepted. */
  'toValidate',
  'neverLoggedIn',
  /** Logged in before, but not for INACTIVE_DAYS days. */
  'inactive',
  'suspended',
] as const;
export type AdminUserFilter = (typeof ADMIN_USER_FILTERS)[number];

export const INACTIVE_DAYS = 90;
export const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 255;

export interface AdminUsersQuery {
  search: string;
  filter: AdminUserFilter;
  sort: AdminUserSort;
  order: 'ASC' | 'DESC';
}

export interface AdminUsersPageQuery extends AdminUsersQuery {
  /** 1-based. */
  page: number;
  pageSize: number;
}

/** A query parameter: absent, or a single string (never an array). */
const single = (raw: Record<string, unknown>, key: string) => {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${key} must be given once`);
  }
  return value;
};

const positiveInt = (
  raw: Record<string, unknown>,
  key: string,
  fallback: number,
  max: number,
) => {
  const value = single(raw, key);
  if (value === undefined || value === '') return fallback;
  if (!/^[1-9]\d{0,6}$/.test(value) || Number(value) > max) {
    throw new BadRequestException(`${key} must be an integer from 1 to ${max}`);
  }
  return Number(value);
};

const oneOf = <T extends string>(
  raw: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T => {
  const value = single(raw, key);
  if (value === undefined || value === '') return fallback;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new BadRequestException(
      `${key} must be one of ${allowed.join(', ')}`,
    );
  }
  return value as T;
};

/** Search, filter and sort of `GET /user-management/users[/export]`. */
export const parseAdminUsersQuery = (
  raw: Record<string, unknown>,
): AdminUsersQuery => {
  const search = (single(raw, 'search') ?? '').trim();
  if (search.length > MAX_SEARCH_LENGTH) {
    throw new BadRequestException('search is too long');
  }
  const order = oneOf(raw, 'order', ['asc', 'desc'] as const, 'asc');
  return {
    search,
    filter: oneOf(raw, 'filter', ADMIN_USER_FILTERS, 'all'),
    sort: oneOf(raw, 'sort', ADMIN_USER_SORTS, 'id'),
    order: order === 'desc' ? 'DESC' : 'ASC',
  };
};

/** The same, plus the page: `?page=1&pageSize=25`. */
export const parseAdminUsersPageQuery = (
  raw: Record<string, unknown>,
): AdminUsersPageQuery => ({
  ...parseAdminUsersQuery(raw),
  page: positiveInt(raw, 'page', 1, 1_000_000),
  pageSize: positiveInt(raw, 'pageSize', 25, MAX_PAGE_SIZE),
});
