import { keepPreviousData, useQuery } from '@tanstack/react-query';
import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';
import { User } from '../../auth/types/types.ts';

/** Columns the server sorts the admin users list by. */
export type AdminUserSort =
  | 'id'
  | 'mail'
  | 'name'
  | 'isAdmin'
  | 'isEmailConfirmed'
  | 'termsValidatedAt'
  | 'createdAt'
  | 'lastConnectedAt'
  | 'loginCounter'
  | 'projectCount'
  | 'manifestCount'
  | 'mediaCount';

export const ADMIN_USER_FILTERS = [
  'all',
  'admins',
  'toValidate',
  'neverLoggedIn',
  'inactive',
] as const;
export type AdminUserFilter = (typeof ADMIN_USER_FILTERS)[number];

export interface AdminUsersParams {
  search: string;
  filter: AdminUserFilter;
  sort: AdminUserSort;
  order: 'asc' | 'desc';
}

export interface AdminUsersPage {
  items: User[];
  total: number;
  page: number;
  pageSize: number;
}

export const ADMIN_USERS_QUERY_KEY = 'admin-users';

const queryString = (params: Record<string, string | number>) =>
  new URLSearchParams(
    Object.entries(params)
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, String(value)]),
  ).toString();

const get = async (path: string) => {
  const response = await fetch(`${import.meta.env.VITE_BACKEND_URL}/${path}`, {
    headers: { Authorization: `Bearer ${storage.getToken()}` },
  });
  if (response.status === 401) {
    // Session over: back to the login page, as fetchBackendAPIConnected does.
    window.location.assign(`${window.location.origin}/disconnect`);
  }
  return response;
};

/** One page of users, searched, filtered and sorted by the server. */
export const fetchAdminUsersPage = async (
  params: AdminUsersParams & { page: number; pageSize: number },
): Promise<AdminUsersPage> => {
  const response = await get(
    `user-management/users?${queryString({ ...params })}`,
  );
  throwIfNotOk(response, 'Users list');
  return response.json();
};

export const useAdminUsersPage = (
  params: AdminUsersParams & { page: number; pageSize: number },
) =>
  useQuery({
    queryKey: [ADMIN_USERS_QUERY_KEY, params],
    queryFn: () => fetchAdminUsersPage(params),
    // The table keeps the current page while the next one loads.
    placeholderData: keepPreviousData,
  });

/** The users matching the search and filter, as a CSV file to save. */
export const downloadAdminUsersCsv = async (params: AdminUsersParams) => {
  const response = await get(
    `user-management/users/export?${queryString({ ...params })}`,
  );
  throwIfNotOk(response, 'Users export');
  const url = window.URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `users-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};
