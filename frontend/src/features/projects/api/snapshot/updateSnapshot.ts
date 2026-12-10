import storage from "../../../../utils/storage.ts";
import { throwIfNotOk } from "../../../../utils/errorMessage.ts";

interface IdtoUpdateSnapshotProps {
  title: string;
  snapshotId: number;
  projectId: number;
}

/** Renames a snapshot; throws an HttpError when the server refuses. */
export const updateSnapshot = async (
  dtoUpdateSnapshot: IdtoUpdateSnapshotProps,
) => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/snapshot/update`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${storage.getToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...dtoUpdateSnapshot,
      }),
    },
  );
  throwIfNotOk(response, "Snapshot update");
  return await response.json();
};
