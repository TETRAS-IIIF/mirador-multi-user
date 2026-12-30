import * as fs from 'fs';
import * as path from 'path';
import { UPLOAD_FOLDER } from './constants';

/**
 * Removes the file of a refused upload. Never throws, and does nothing for a
 * path outside UPLOAD_FOLDER.
 */
export async function removeUploadedFile(filePath?: string): Promise<void> {
  if (!filePath) return;
  const file = path.resolve(filePath);
  if (!file.startsWith(path.resolve(UPLOAD_FOLDER) + path.sep)) return;
  await fs.promises.unlink(file).catch(() => undefined);
}
