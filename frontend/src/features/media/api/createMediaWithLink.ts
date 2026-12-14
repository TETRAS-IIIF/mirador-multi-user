import storage from '../../../utils/storage.ts';
import { LinkMediaDto } from '../types/types.ts';
import { HttpError } from '../../../utils/errorMessage.ts';

export const createMediaLink = async (mediaLinkDto: LinkMediaDto) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-media-group/media/link`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(mediaLinkDto),
    },
  );

  if (!response.ok) {
    // The server's message (400, or 422 for an image it cannot process) or a
    // translation key; the status tells the user what to do next.
    const errorBody =
      response.status === 400 || response.status === 422
        ? await response.json().catch(() => null)
        : null;
    throw new HttpError(
      response.status,
      errorBody?.message ?? 'media_creation_failed',
    );
  }

  return await response.json();
};
