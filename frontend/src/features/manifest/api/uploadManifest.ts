import storage from "../../../utils/storage.ts";
import { UploadAndLinkManifestDto } from "../types/types.ts";
import { manifestSaveError } from "../validation/manifestValidation.ts";

/** Uploads a manifest file; rejects with a `ManifestSaveError` when refused. */
export const uploadManifest = async (
  createManifestDto: UploadAndLinkManifestDto,
) => {
  const token = storage.getToken();
  const formData = new FormData();
  formData.append("file", createManifestDto.file!);
  formData.append("idCreator", createManifestDto.idCreator.toString());

  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest/upload`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    },
  );

  if (!response.ok) {
    // The caller shows why: the server's message, or the IIIF issues.
    throw await manifestSaveError(response, "Manifest upload failed");
  }

  const data = await response.json();
  return data;
};
