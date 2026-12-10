import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Starts acting as another user. Throws an HttpError when refused. */
export const initiateImpersonation = async (userId: number) => {
  const token = storage.getToken();

  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/auth/impersonate/initiate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetUserId: userId }),
    },
  );
  throwIfNotOk(response, 'Impersonation');

  const { oidcLogoutUrl, access_token } = await response.json();

  if (oidcLogoutUrl) {
    window.location.href = oidcLogoutUrl;
    return;
  }

  if (access_token) {
    storage.setToken(access_token);
    storage.setIsImpersonating(true);
    window.location.href = '/app/projects';
  }
};

/**
 * Exchanges the single-use impersonation token for a session. Throws an
 * HttpError when refused.
 */
export const handleImpersonationCallback = async (
  token: string,
  userId: number,
) => {
  try {
    const response = await fetch(
      `${import.meta.env.VITE_BACKEND_URL}/auth/impersonate/callback?token=${encodeURIComponent(token)}&userId=${userId}`,
      { method: 'POST' },
    );
    throwIfNotOk(response, 'Impersonation');

    const { access_token } = await response.json();

    storage.setToken(access_token);
    storage.setIsImpersonating(true);
    window.location.href = '/app/projects';
  } catch (error) {
    sessionStorage.removeItem('impersonation_processing');
    throw error;
  }
};
