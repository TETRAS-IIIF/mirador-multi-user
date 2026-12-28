import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';
import { User } from '../../auth/types/types.ts';
import type { PaidPlan, PlanStatus } from '../../user-setting/api/billing.ts';

/** Columns the server sorts the admin users list by. */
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

export const ADMIN_USER_FILTERS = [
  'all',
  'admins',
  'toValidate',
  'neverLoggedIn',
  'inactive',
  'suspended',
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

export interface AdminUserDetailItem {
  id: number;
  title: string;
  createdAt: string;
}

/** One user for the admin detail page. */
export interface AdminUserDetail {
  user: User;
  latestProjects: AdminUserDetailItem[];
  latestManifests: AdminUserDetailItem[];
  latestMedia: AdminUserDetailItem[];
}

export const ADMIN_USER_QUERY_KEY = 'admin-user';

export const fetchAdminUser = async (
  userId: number,
): Promise<AdminUserDetail> => {
  const response = await get(`user-management/users/${userId}`);
  throwIfNotOk(response, 'User');
  return response.json();
};

export const useAdminUser = (userId: number) =>
  useQuery({
    queryKey: [ADMIN_USER_QUERY_KEY, userId],
    queryFn: () => fetchAdminUser(userId),
    // A missing user stays missing: don't ask three more times.
    retry: false,
  });

/** An admin action on one user (`POST /user-management/users/:id/<action>`). */
export const adminUserAction = async (
  userId: number,
  action: 'suspend' | 'reactivate' | 'resend-confirmation' | 'password-reset',
) => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/user-management/users/${userId}/${action}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${storage.getToken()}` },
    },
  );
  if (response.status === 401) {
    window.location.assign(`${window.location.origin}/disconnect`);
  }
  throwIfNotOk(response, `User ${action}`);
};

const ADMIN_USER_PLAN_QUERY_KEY = 'admin-user-plan';

/** The plan of a user; `plan` is null when the instance has no plans. */
export const useAdminUserPlan = (userId: number) =>
  useQuery({
    queryKey: [ADMIN_USER_PLAN_QUERY_KEY, userId],
    queryFn: async (): Promise<PlanStatus> => {
      const response = await get(`user-management/users/${userId}/plan`);
      return throwIfNotOk(response, 'User plan').json();
    },
    retry: false,
  });

/** Gives a plan until a day included (YYYY-MM-DD), or takes it back (null). */
export const useGrantPlan = (userId: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      granted: { plan: PaidPlan; until: string } | null,
    ): Promise<PlanStatus> => {
      const response = await fetch(
        `${import.meta.env.VITE_BACKEND_URL}/user-management/users/${userId}/plan`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${storage.getToken()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(granted ?? { plan: null }),
        },
      );
      return throwIfNotOk(response, 'Giving a plan').json();
    },
    onSuccess: (status) =>
      queryClient.setQueryData([ADMIN_USER_PLAN_QUERY_KEY, userId], status),
  });
};
