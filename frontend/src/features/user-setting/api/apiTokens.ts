import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export type ApiTokenScope = 'read' | 'write';

export interface ApiToken {
  id: number;
  name: string;
  /** The start of the token (`mmu_pat_ab12`), to recognise it. */
  prefix: string;
  scope: ApiTokenScope;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface CreateApiTokenRequest {
  name: string;
  scope: ApiTokenScope;
  /** Null: never expires. */
  expiresInDays: number | null;
}

const call = async (path: string, init: RequestInit = {}, what: string) => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/api-tokens${path}`,
    {
      ...init,
      headers: {
        ...init.headers,
        Authorization: `Bearer ${storage.getToken()}`,
      },
    },
  );
  return throwIfNotOk(response, what);
};

export const listApiTokens = async (): Promise<ApiToken[]> =>
  (await call('', {}, 'Listing API tokens')).json();

/** The clear token is in this answer only. */
export const createApiToken = async (
  body: CreateApiTokenRequest,
): Promise<{ token: string; apiToken: ApiToken }> =>
  (
    await call(
      '',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      'Creating an API token',
    )
  ).json();

export const revokeApiToken = async (id: number): Promise<void> => {
  await call(`/${id}`, { method: 'DELETE' }, 'Revoking an API token');
};

export const revokeAllApiTokens = async (): Promise<void> => {
  await call('', { method: 'DELETE' }, 'Revoking the API tokens');
};
