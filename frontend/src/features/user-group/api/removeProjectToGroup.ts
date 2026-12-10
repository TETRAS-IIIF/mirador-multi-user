import storage from "../../../utils/storage.ts";
import { RemoveProjectToGroupDto } from "../types/types.ts";
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export const removeProjectToGroup = async (dto: RemoveProjectToGroupDto) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/project/${dto.projectId}/${dto.groupId}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    },
  );
  throwIfNotOk(response, 'Project access removal');
};
