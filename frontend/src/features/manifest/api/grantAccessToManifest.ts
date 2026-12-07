import storage from "../../../utils/storage.ts";
import { grantAccessToManifestDto } from "../types/types.ts";
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

export const grantAccessToManifest = async (
  grantAccessToManifestDto: grantAccessToManifestDto,
) => {
  const token = storage.getToken();
  try {
    const response = await fetch(
      `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest/add`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(grantAccessToManifestDto),
      },
    );
    throwIfNotOk(response, 'Manifest sharing');

    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Error granting access to manifest:", error);
    throw error;
  }
};
