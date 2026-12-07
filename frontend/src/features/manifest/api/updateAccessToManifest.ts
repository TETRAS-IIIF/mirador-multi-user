import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export const updateAccessToManifest = async (
  manifestId: number,
  userGroupId: number,
  rights: ITEM_RIGHTS,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/relation`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        manifestId: manifestId,
        userGroupId: userGroupId,
        rights: rights,
      }),
    },
  );
  throwIfNotOk(response, 'Manifest rights change');
};
