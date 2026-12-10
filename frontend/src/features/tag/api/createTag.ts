import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Creates a tag. Throws an HttpError when refused. */
export const createTag = async (name: string) => {
  const token = storage.getToken();
  const response = await fetch(`${import.meta.env.VITE_BACKEND_URL}/tag`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: name,
    }),
  });
  throwIfNotOk(response, 'Tag creation');
  return await response.json();
};
