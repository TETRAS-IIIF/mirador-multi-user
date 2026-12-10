import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export const updateAccessToMedia = async (
  mediaId: number,
  userGroupId: number,
  rights: ITEM_RIGHTS,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-media-group/relation`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mediaId: mediaId,
        userGroupId: userGroupId,
        rights: rights,
      }),
    },
  );
  // 204 on success: no body to read.
  throwIfNotOk(response, 'Media rights change');
};
