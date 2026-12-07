import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Removes a user from a group. Throws an HttpError when refused. */
export const removeAccessToGroup = async (groupId: number, userId: number) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-user-group/remove-access/${groupId}/${userId}`,
    {
      method: 'DELETE',
      headers: {
        authorization: `Bearer ${token}`,
      },
    },
  );
  throwIfNotOk(response, 'Group access removal');
};
