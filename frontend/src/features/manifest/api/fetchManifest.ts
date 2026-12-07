import { uploadedFileUrl } from '../../../utils/mediaUrls.ts';

export const fetchManifest = async (
  hash: string,
  path: string,
): Promise<Record<string, string> | undefined> => {
  try {
    const response = await fetch(uploadedFileUrl(hash, path), {
      method: 'GET',
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch manifest: ${response.statusText}`);
    }
    const toreturn = await response.json();
    return toreturn;
  } catch (err) {
    console.error(err);
  }
};
