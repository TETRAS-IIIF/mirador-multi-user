/***********************************************************
 * Locations of uploaded files: folder on disk and public URL.
 *
 * Uploaded files live in UPLOAD_FOLDER/<hash>/<file> and are served by
 * the file server (Caddy) at CADDY_URL/<hash>/<file>. Every place that
 * builds such a path or URL goes through these helpers, so the way files
 * are served can change in one place.
 **********************************************************/
import { UPLOAD_FOLDER } from './constants';

/** Name of the preview image written next to an uploaded media. */
export const THUMBNAIL_FILE_NAME = 'thumbnail.webp';

/** Internal address of the file server inside the Docker network. */
export const INTERNAL_FILE_SERVER_URL = 'http://caddy';

/** Folder of one upload on disk: `UPLOAD_FOLDER/<hash>` (absolute). */
export function uploadDir(hash: string): string {
  return `${UPLOAD_FOLDER}/${hash}`;
}

/** Public base URL of the file server, without trailing slash. */
export function fileServerBaseUrl(): string {
  return (process.env.CADDY_URL ?? '').replace(/\/+$/, '');
}

/**
 * Public URL of an uploaded file: `CADDY_URL/<hash>/<fileName>`.
 * CADDY_URL is used as configured (no trailing-slash trimming), as the
 * URLs already stored in manifests were built that way.
 */
export function uploadedFileUrl(hash: string, fileName: string): string {
  return `${process.env.CADDY_URL}/${hash}/${fileName}`;
}

/** URL of an uploaded file through the internal file server address. */
export function internalFileUrl(filePath: string): string {
  return `${INTERNAL_FILE_SERVER_URL}/${filePath}`;
}
