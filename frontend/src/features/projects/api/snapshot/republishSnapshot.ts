import storage from "../../../../utils/storage.ts";
import { throwIfNotOk } from "../../../../utils/errorMessage.ts";
import { Snapshot } from "../../types/types.ts";

interface IdtoRepublishSnapshotProps {
  snapshotId: number;
  projectId: number;
}

/**
 * Replaces a snapshot's content with the project as it is now, keeping its
 * link, title and Explore card. Throws an HttpError when the server refuses:
 * 403 publishing off or no rights, 404 not in this project, 409 taken down,
 * 400 no workspace, 413 too large.
 */
export const republishSnapshot = async (
  dtoRepublishSnapshot: IdtoRepublishSnapshotProps,
): Promise<Snapshot> => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-group-project/snapshot/republish`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${storage.getToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        snapshotId: dtoRepublishSnapshot.snapshotId,
        projectId: dtoRepublishSnapshot.projectId,
      }),
    },
  );
  throwIfNotOk(response, "Snapshot update from project");
  return await response.json();
};
