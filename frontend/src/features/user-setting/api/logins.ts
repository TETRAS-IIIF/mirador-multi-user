import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export interface LoginEvent {
  id: number;
  createdAt: string;
  method: 'password' | 'oidc';
  /** The network the login came from (IP truncated), or null. */
  network: string | null;
  userAgent: string | null;
}

export const getMyLogins = async (): Promise<LoginEvent[]> => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/users/me/logins`,
    { headers: { Authorization: `Bearer ${storage.getToken()}` } },
  );
  return throwIfNotOk(response, 'Loading your logins').json();
};
