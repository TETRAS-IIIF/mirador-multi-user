import { BadRequestException } from '@nestjs/common';
import { resolve, sep } from 'path';
import { UPLOAD_FOLDER } from './constants';

/**
 * Absolute path of `parts` (hash, file name...) inside UPLOAD_FOLDER.
 * Refuses a path that would leave the folder (`..`, absolute parts).
 */
export function inUploadFolder(...parts: string[]): string {
  const target = resolve(UPLOAD_FOLDER, ...parts.map((p) => p ?? ''));
  if (!target.startsWith(UPLOAD_FOLDER + sep)) {
    throw new BadRequestException('Invalid upload location.');
  }
  return target;
}
