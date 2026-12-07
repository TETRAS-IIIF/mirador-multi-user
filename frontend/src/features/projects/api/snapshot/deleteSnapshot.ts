import storage from "../../../../utils/storage.ts";
import { throwIfNotOk } from "../../../../utils/errorMessage.ts";

interface IdtoDeleteSnapshotProps {
  snapshotId: number;
  projectId: number;
}

/** Deletes a snapshot; throws an HttpError when the server refuses. */
export const deleteSnapshot = async (
  dtoDeleteSnapshot: IdtoDeleteSnapshotProps,
) => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/snapshot/delete/${dtoDeleteSnapshot.snapshotId}/${dtoDeleteSnapshot.projectId}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  // The server answers with an empty body.
  throwIfNotOk(response, "Snapshot removal");
};
