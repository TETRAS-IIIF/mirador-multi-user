import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/**
 * Saves the user's language. Throws an HttpError when refused, or the fetch
 * error when the server can't be reached; the session is kept either way.
 */
export const updatePreferredLanguage = async (
  userId: number,
  preferredLanguage: string,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-user-group/updateLanguage/${userId}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ preferredLanguage }),
    },
  );
  throwIfNotOk(response, 'Language update');
};
