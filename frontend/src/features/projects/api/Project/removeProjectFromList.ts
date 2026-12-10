import storage from "../../../../utils/storage.ts";
import { throwIfNotOk } from '../../../../utils/errorMessage.ts';

export const removeProjectFromList = async (projectId: number) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/remove-project/${projectId}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    },
  );
  throwIfNotOk(response, 'Removal from the list');
};
