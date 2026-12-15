import { promises as fs } from 'fs';
import { join } from 'path';

/**
 * Total size in bytes of the files under `folder` (recursive, symbolic links
 * not followed). A missing folder counts as 0.
 */
export async function folderSize(folder: string): Promise<number> {
  let entries: import('fs').Dirent[];
  try {
    entries = await fs.readdir(folder, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  let total = 0;
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      total += await folderSize(path);
    } else if (entry.isFile()) {
      total += (await fs.stat(path)).size;
    }
  }
  return total;
}
