import storage from '../../../utils/storage.ts';
import { HttpError } from '../../../utils/errorMessage.ts';

/**
 * Revokes every login token of the user (all browsers and devices, copied API
 * tokens included), then leaves this session like a normal logout.
 */
export const logoutEverywhere = async () => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/auth/logout-all`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${storage.getToken()}`,
      },
    },
  );
  if (!response.ok) {
    throw new HttpError(
      response.status,
      `Failed to log out everywhere (${response.status})`,
    );
  }
  const data = await response.json();
  storage.clearToken();
  if (data?.url) {
    window.location.href = data.url;
    return;
  }
  window.location.reload();
};
