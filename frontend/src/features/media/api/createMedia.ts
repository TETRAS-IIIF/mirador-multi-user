import storage from '../../../utils/storage.ts';
import { CreateMediaDto } from '../types/types.ts';

/** Error codes the backend sends (body `error`) for a refused image. */
export const IMAGE_TOO_LARGE = 'IMAGE_TOO_LARGE';
export const IMAGE_UNREADABLE = 'IMAGE_UNREADABLE';

/** Error thrown when the backend refuses an uploaded file. */
export class MediaUploadError extends Error {
  constructor(
    public readonly status: number,
    /** The backend's error code (body `error`), when it sent one. */
    public readonly code?: string,
  ) {
    super(`Media upload failed with status ${status}`);
    this.name = 'MediaUploadError';
  }
}

/** The `error` field of a JSON error answer, if any. */
export const uploadErrorCode = async (
  response: Response,
): Promise<string | undefined> => {
  try {
    const body = await response.json();
    return typeof body?.error === 'string' ? body.error : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Uploads one file as a media. Throws a MediaUploadError when the backend
 * answers with an error status, so callers can report each failed file.
 */
export const createMedia = async (mediaDto: CreateMediaDto) => {
  const token = storage.getToken();
  const formData = new FormData();

  // Send the bare file name: for files picked from a folder, browsers send
  // the relative path ("folder/sub/p01.jpg"), which would become the title.
  formData.append('file', mediaDto.file, mediaDto.file.name);
  formData.append('idCreator', mediaDto.idCreator.toString());
  formData.append('user_group', JSON.stringify(mediaDto.user_group));
  if (mediaDto.tags?.length) {
    formData.append('tags', JSON.stringify(mediaDto.tags));
  }

  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-media-group/media/upload`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    },
  );

  if (!response.ok) {
    throw new MediaUploadError(
      response.status,
      await uploadErrorCode(response),
    );
  }

  return await response.json();
};
