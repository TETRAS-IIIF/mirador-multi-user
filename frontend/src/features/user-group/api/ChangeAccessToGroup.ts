import storage from '../../../utils/storage.ts';
import { changeAccessToGroupDto } from '../types/types.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Changes a member's rights in a group. Throws an HttpError when refused. */
export const ChangeAccessToGroup = async (
  groupId: number,
  updateData: changeAccessToGroupDto,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-user-group/change-access`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        rights: updateData.rights,
        userId: updateData.userId,
        groupId: groupId,
      }),
    },
  );
  throwIfNotOk(response, 'Rights change');
};
