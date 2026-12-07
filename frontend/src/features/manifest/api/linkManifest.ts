import storage from '../../../utils/storage.ts';
import { UploadAndLinkManifestDto } from '../types/types.ts';
import { HttpError } from '../../../utils/errorMessage.ts';

export const linkManifest = async (
  createManifestDto: UploadAndLinkManifestDto,
) => {
  const token = storage.getToken();

  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest/link`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(createManifestDto),
    },
  );
  if (!response.ok) {
    throw new HttpError(response.status, `Error: ${response.statusText}`);
  }

  return await response.json();
};
