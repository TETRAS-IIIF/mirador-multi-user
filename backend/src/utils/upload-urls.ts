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

/**
 * Public base URL of the IIIF Image server (Cantaloupe), without trailing
 * slash. Empty when no image server is configured.
 */
export function imageServerBaseUrl(): string {
  return (process.env.IIIF_IMAGE_SERVER_URL ?? '').trim().replace(/\/+$/, '');
}

/**
 * Extensions the image server reads. Cantaloupe 5 cannot read WebP, so
 * WebP files (and the thumbnail.webp previews) stay on the file server only.
 */
const IMAGE_SERVICE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'tif',
  'tiff',
  'gif',
  'bmp',
]);

/**
 * Id of the IIIF Image API service of an uploaded image:
 * `IIIF_IMAGE_SERVER_URL/iiif/<version>/<hash>~<encoded fileName>`, or
 * null when there is none: no image server configured, a format the server
 * cannot read, or a `~` in the name (the server reads every `~` as a `/`).
 * `fileName` is the decoded name of the file in the upload folder.
 * `version` is the Image API version: 3 by default, 2 for IIIF
 * Presentation 2 manifests. `baseUrl` overrides IIIF_IMAGE_SERVER_URL.
 */
export function imageServiceId(
  hash: string,
  fileName: string,
  version: 2 | 3 = 3,
  baseUrl: string = imageServerBaseUrl(),
): string | null {
  if (!baseUrl || !hash || !fileName) return null;
  if (/[~/\\]/.test(hash) || /[~/\\]/.test(fileName)) return null;
  if (hash === '.' || hash === '..') return null;
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (!fileName.includes('.') || !IMAGE_SERVICE_EXTENSIONS.has(extension)) {
    return null;
  }
  return `${baseUrl}/iiif/${version}/${hash}~${encodeURIComponent(fileName)}`;
}
