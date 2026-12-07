import { updateManifestJsonDto } from "../types/types.ts";
import storage from "../../../utils/storage.ts";

/** Replaces the JSON of a manifest stored in MMU; rejects when it fails. */
export const updateManifestJson = async (manifest: updateManifestJsonDto) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest/updateJson`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(manifest),
    },
  );
  if (!response.ok) {
    throw new Error(`Manifest save failed (${response.status})`);
  }
  const toReturn = await response.json();
  return toReturn;
};
