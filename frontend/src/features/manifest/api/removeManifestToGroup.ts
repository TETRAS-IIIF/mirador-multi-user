import storage from "../../../utils/storage.ts";
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export const removeManifestToGroup = async (manifestId: number, groupId:number) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest/${manifestId}/${groupId}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    },
  );
  throwIfNotOk(response, 'Manifest access removal');
};
