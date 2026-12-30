import { DataSource, IsNull, Not } from 'typeorm';
import { Manifest } from '../BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../BaseEntities/media/entities/media.entity';
import { mediaOrigin } from '../enum/origins';
import { folderSize } from '../utils/folder-size';
import { inUploadFolder } from '../utils/upload-folder';

/** Upload folders (hashes) of the user's uploaded media and stored manifests. */
async function uploadFolders(
  db: DataSource,
  userId: number,
): Promise<Set<string>> {
  const [mediaRows, manifestRows] = await Promise.all([
    db.getRepository(Media).find({
      where: {
        idCreator: userId,
        origin: mediaOrigin.UPLOAD,
        hash: Not(IsNull()),
      },
      select: { id: true, hash: true },
      withDeleted: true,
    }),
    db.getRepository(Manifest).find({
      where: { idCreator: userId, hash: Not(IsNull()) },
      select: { id: true, hash: true },
    }),
  ]);
  return new Set(
    [...mediaRows, ...manifestRows]
      .map((row) => row.hash)
      .filter((hash): hash is string => Boolean(hash)),
  );
}

/** Disk used by the files of the user's media (trash included) and manifests. */
export async function storageUsed(
  db: DataSource,
  userId: number,
): Promise<number> {
  let bytes = 0;
  for (const hash of await uploadFolders(db, userId)) {
    let folder: string;
    try {
      folder = inUploadFolder(hash);
    } catch {
      continue; // A hash that would leave the upload folder: not counted.
    }
    bytes += await folderSize(folder);
  }
  return bytes;
}
