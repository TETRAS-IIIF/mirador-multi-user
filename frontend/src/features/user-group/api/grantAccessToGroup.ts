import storage from '../../../utils/storage.ts';
import { UserGroup } from '../types/types.ts';
import { User } from '../../auth/types/types.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Adds a user to a group. Throws an HttpError when refused. */
export const grantAccessToGroup = async (user: User, user_group: UserGroup) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-user-group/access`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        userId: user.id,
        user_groupId: user_group.id,
      }),
    },
  );
  throwIfNotOk(response, 'Group access');
};
