import {
  isFileSizeOverLimit,
  isValidFileForUpload,
} from '../../../utils/utils.ts';
import { MediaUploadError } from '../api/createMedia.ts';

export type UploadRejectionReason = 'unsupported' | 'tooLarge' | 'server';

export type UploadRejection = {
  name: string;
  reason: UploadRejectionReason;
};

export type UploadSummary<T = unknown> = {
  uploaded: number;
  rejected: UploadRejection[];
  /** What `upload` returned for each uploaded file, in upload order. */
  results: T[];
};

/** Hidden files (".DS_Store", files inside ".git/"...) are never uploaded. */
export const isHiddenFile = (file: File) => {
  const path = file.webkitRelativePath || file.name;
  return path.split('/').some((segment) => segment.startsWith('.'));
};

/**
 * Splits a selection into the files to upload and the files rejected before
 * any request (unsupported type, over the size limit). Hidden files are
 * dropped silently. `maxSizeMb` is ignored when it is not a positive number.
 */
export const splitFilesForUpload = (
  files: File[],
  maxSizeMb: number | undefined,
) => {
  const accepted: File[] = [];
  const rejected: UploadRejection[] = [];
  const hasLimit = typeof maxSizeMb === 'number' && maxSizeMb > 0;

  for (const file of files) {
    if (isHiddenFile(file)) continue;
    if (!isValidFileForUpload(file)) {
      rejected.push({ name: file.name, reason: 'unsupported' });
    } else if (hasLimit && isFileSizeOverLimit(file, maxSizeMb)) {
      rejected.push({ name: file.name, reason: 'tooLarge' });
    } else {
      accepted.push(file);
    }
  }
  return { accepted, rejected };
};

const reasonFromError = (error: unknown): UploadRejectionReason => {
  if (error instanceof MediaUploadError) {
    if (error.status === 413) return 'tooLarge';
    if (error.status === 415) return 'unsupported';
  }
  return 'server';
};

/**
 * Uploads files one after the other. A failed file does not stop the others:
 * it is added to the returned rejections.
 */
export const uploadFilesSequentially = async <T>(
  files: File[],
  upload: (file: File) => Promise<T>,
  onProgress?: (done: number, total: number) => void,
): Promise<UploadSummary<T>> => {
  const rejected: UploadRejection[] = [];
  const results: T[] = [];
  let uploaded = 0;

  for (let i = 0; i < files.length; i++) {
    onProgress?.(i, files.length);
    try {
      results.push(await upload(files[i]));
      uploaded++;
    } catch (error) {
      rejected.push({ name: files[i].name, reason: reasonFromError(error) });
    }
  }
  onProgress?.(files.length, files.length);
  return { uploaded, rejected, results };
};
