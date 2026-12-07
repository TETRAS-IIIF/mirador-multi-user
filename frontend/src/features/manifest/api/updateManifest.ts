import { Manifest } from '../types/types.ts';
import storage from '../../../utils/storage.ts';

export const updateManifest = async (manifest: Manifest) => {
  const token = storage.getToken();

  // Front-end only fields, not sent to the backend.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { json, shared, share, templates, ...manifestToUpdate } =
    manifest as Manifest & { templates?: unknown };
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(manifestToUpdate),
    },
  );
  if (!response.ok) {
    throw new Error(`Manifest update failed (${response.status})`);
  }
  return await response.json();
};
