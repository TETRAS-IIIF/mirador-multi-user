import storage from "../../../utils/storage.ts";
import { manifestCreationDto } from "../types/types.ts";
import { manifestSaveError } from "../validation/manifestValidation.ts";

/** Creates a manifest; rejects with a `ManifestSaveError` when refused. */
export const createManifest = async (
  createManifestDto: manifestCreationDto,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest/creation`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(createManifestDto),
    },
  );
  if (!response.ok) {
    // The caller shows why: the server's message, or the IIIF issues.
    throw await manifestSaveError(response, "Manifest creation failed");
  }
  return response.json();
};
