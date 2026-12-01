/**
 * URLs of files hosted on MMU's file server (Caddy).
 *
 * Uploaded media, manifests and snapshots live at
 * `VITE_CADDY_URL/<hash>/<file>`. Every place that builds such a URL goes
 * through these helpers, so the way files are served (for example an IIIF
 * image server for images) can change in one place.
 */

/** Name of the preview image the backend writes next to an uploaded media. */
export const THUMBNAIL_FILE_NAME = 'thumbnail.webp';

interface HostedFile {
  hash?: string;
  path?: string;
}

/** Base URL of the file server, as configured at build time. */
export const fileServerUrl = (): string | undefined =>
  import.meta.env.VITE_CADDY_URL;

/** URL of a path on the file server: `VITE_CADDY_URL/<path>`. */
export const fileServerPathUrl = (path: string): string =>
  `${fileServerUrl()}/${path}`;

/** URL of an uploaded file: `VITE_CADDY_URL/<hash>/<fileName>`. */
export const uploadedFileUrl = (
  hash: string | undefined,
  fileName: string | undefined,
): string => `${fileServerUrl()}/${hash}/${fileName}`;

/** URL of a hosted media or manifest file, from its hash and path. */
export const hostedFileUrl = (item: HostedFile): string =>
  uploadedFileUrl(item.hash, item.path);

/** URL of the preview image of an uploaded media. */
export const mediaThumbnailUrl = (media: { hash?: string }): string =>
  uploadedFileUrl(media.hash, THUMBNAIL_FILE_NAME);

/**
 * Base URL of the IIIF Image API service serving this media, when there is
 * one. Not wired: the frontend builds no manifest or canvas itself. The
 * backend adds the image service (IIIF_IMAGE_SERVER_URL) to the manifests
 * it creates, and the viewer reads it from there. Always undefined.
 */
export const imageServiceBaseUrl = (
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- used once an image server is configured
  _media: HostedFile,
): string | undefined => undefined;
