import { AddProjectToGroupDto } from '../types/types.ts';
import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Shares a project with a user or group. Throws an HttpError when refused. */
export const addProjectToGroup = async (dto: AddProjectToGroupDto) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/project/add`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        projectId: dto.projectId,
        groupId: dto.groupId,
      }),
    },
  );
  throwIfNotOk(response, 'Project sharing');
};
