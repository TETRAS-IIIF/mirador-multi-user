import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export type Plan = 'free' | 'pro' | 'max';

/** Null: no limit. */
export interface UsageLimits {
  projects: number | null;
  manifests: number | null;
  media: number | null;
  storageBytes: number | null;
}

export interface UserUsage {
  projects: number;
  manifests: number;
  media: number;
  mediaInTrash: number;
  storageBytes: number;
  limits: UsageLimits;
  /** Null: no plans here. Absent: older backend. */
  plan?: Plan | 'unknown' | null;
  /** Where to change plan. */
  subscriptionUrl?: string | null;
  computedAt: string;
}

export const getMyUsage = async (): Promise<UserUsage> => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/users/me/usage`,
    { headers: { Authorization: `Bearer ${storage.getToken()}` } },
  );
  return throwIfNotOk(response, 'Loading your usage').json();
};
