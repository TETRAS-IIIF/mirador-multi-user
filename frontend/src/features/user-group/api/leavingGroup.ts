import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** The current user leaves a group. Throws an HttpError when refused. */
export const leavingGroup = async (groupId: number) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-user-group/leaving-group/${groupId}`,
    {
      method: 'DELETE',
      headers: {
        authorization: `Bearer ${token}`,
      },
    },
  );
  throwIfNotOk(response, 'Leaving the group');
};
