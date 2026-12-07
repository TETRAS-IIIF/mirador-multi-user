import storage from "../../../../utils/storage.ts";
import { throwIfNotOk } from "../../../../utils/errorMessage.ts";

interface IdtoProjectSnapshotProps {
  title: string;
  hash?: string;
  projectId: number;
}

/** Creates a snapshot; throws an HttpError (400: no workspace saved yet). */
export const generateSnapshot = async (
  dtoProjectSnapshot: IdtoProjectSnapshotProps,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/snapshot/`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...dtoProjectSnapshot,
      }),
    },
  );
  throwIfNotOk(response, "Snapshot generation");
  return await response.json();
};
