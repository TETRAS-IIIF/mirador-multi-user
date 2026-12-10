import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Assigns a tag to an object. Throws an HttpError when refused. */
export const tagging = async (tagTitle: string, objectId: number) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/tagging/assign`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tagTitle,
        objectId,
      }),
    },
  );
  throwIfNotOk(response, 'Tag assignment');
};
