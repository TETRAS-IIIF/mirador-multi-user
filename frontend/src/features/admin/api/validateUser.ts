import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/**
 * An admin marks a user's mail and terms of use as validated. Throws an
 * HttpError when refused. The admin's own session is not touched.
 */
export const validateUser = async (userId: number) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-user-group/validate-user/${userId}`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    },
  );
  throwIfNotOk(response, 'User validation');
};
