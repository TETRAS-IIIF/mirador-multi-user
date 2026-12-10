import { uploadedFileUrl } from '../../../utils/mediaUrls.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** The JSON of a hosted manifest; throws an HttpError when unavailable. */
export const fetchManifest = async (
  hash: string,
  path: string,
): Promise<Record<string, string>> => {
  const response = await fetch(uploadedFileUrl(hash, path), {
    method: "GET",
  });
  throwIfNotOk(response, "Manifest download");
  return await response.json();
};
