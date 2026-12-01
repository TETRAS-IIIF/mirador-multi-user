import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import * as sharp from 'sharp';
import { promises as fsp } from 'fs';
import { resolve, sep } from 'path';
import { UPLOAD_FOLDER } from '../constants';
import {
  fileServerBaseUrl,
  imageServiceId,
  internalFileUrl,
  uploadedFileUrl,
} from '../upload-urls';
import {
  computeCanvasSize,
  fetchYouTubeMeta,
  getPeerTubeVideoDetails,
  getPeerTubeVideoID,
  isImage,
  isPeerTubeVideo,
  isVideo,
  isYouTubeVideo,
  getYouTubeVideoID,
  MediaFetchOptions,
} from './utils';
import { generateRandomFolderName } from '../hashGenerator';

/** Host of the internal file server (Caddy) on the compose network. */
const INTERNAL_FILE_SERVER_HOST = 'caddy';
import { serializeToValidUrl } from '../serializeToValideUrl';

/** One media of a canvas, as sent by the creation form. */
export interface CreationMedia {
  value: string;
  /** Layer label, used when the canvas has several layers. */
  label?: string;
  width?: number;
  height?: number;
  duration?: number;
}

/** One canvas of the creation form: one media, or several image layers. */
export interface CreationCanvas {
  label?: string;
  /** The first media is the default layer. */
  media: CreationMedia[];
}

/** A media resolved to its painting body and size. */
export interface ResolvedMedia {
  kind: 'image' | 'video';
  body: Record<string, unknown>;
  width: number;
  height: number;
  duration?: number;
  /** Canvas label used when the form gives none. */
  defaultLabel: string;
}

/**
 * Builds a canvas from its resolved media. One media gives a plain painting
 * annotation, as before; several give a IIIF `Choice` (layers), the first
 * one being the default. Ids are derived from the canvas position, so two
 * canvases never share an id.
 */
export function buildCanvas(
  manifestBase: string,
  position: number,
  canvas: Pick<CreationCanvas, 'label'> & {
    layers: (ResolvedMedia & { label?: string })[];
  },
) {
  const [first] = canvas.layers;
  if (!first) {
    throw new BadRequestException(`Canvas ${position} has no media.`);
  }
  if (
    canvas.layers.length > 1 &&
    canvas.layers.some((layer) => layer.kind !== 'image')
  ) {
    throw new BadRequestException(
      `Canvas ${position}: layers are only supported for images.`,
    );
  }
  const canvasId = `${manifestBase}/canvas/${position}`;
  const body =
    canvas.layers.length === 1
      ? first.body
      : {
          type: 'Choice',
          items: canvas.layers.map((layer, index) => ({
            ...layer.body,
            label: {
              en: [layer.label?.trim() || `Layer ${index + 1}`],
            },
          })),
        };
  return {
    id: canvasId,
    type: 'Canvas',
    height: first.height,
    width: first.width,
    ...(first.duration !== undefined ? { duration: first.duration } : {}),
    label: { en: [canvas.label?.trim() || first.defaultLabel] },
    items: [
      {
        id: `${canvasId}/annotation-page/1`,
        type: 'AnnotationPage',
        items: [
          {
            id: `${canvasId}/annotation/1`,
            type: 'Annotation',
            motivation: 'painting',
            target: canvasId,
            body,
          },
        ],
      },
    ],
  };
}

/**
 * Path of a file on MMU's own file server (Caddy), or null for any other
 * URL. Such files are read through the backend's internal address.
 */
export function mmuFilePath(value: string): string | null {
  const local = value.match(/^https?:\/\/localhost:\d+\/(.*)$/);
  if (local) return local[1];
  const baseUrl = fileServerBaseUrl();
  if (baseUrl && value.startsWith(`${baseUrl}/`)) {
    return value.slice(baseUrl.length + 1);
  }
  return null;
}

/**
 * Image MIME type from a file name (the browser does not send one), or
 * undefined for an unknown extension.
 */
function imageTypeFromName(value: string): string | undefined {
  const extension = value.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
  const types: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    avif: 'image/avif',
    bmp: 'image/bmp',
  };
  return types[extension ?? ''];
}

const MAX_SIDE = 100_000;
const validSize = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_SIDE;

/**
 * Location of a file of MMU's file server in the upload folder it serves
 * (shared volume): decoded path relative to the folder, and absolute path.
 * Refuses paths leaving the folder.
 */
function uploadedFileLocation(filePath: string): {
  relative: string;
  absolute: string;
} {
  let relative: string;
  try {
    relative = decodeURIComponent(filePath.split(/[?#]/)[0]);
  } catch {
    throw new BadRequestException('Invalid media path.');
  }
  const root = resolve(UPLOAD_FOLDER);
  const absolute = resolve(root, relative);
  if (!absolute.startsWith(root + sep)) {
    throw new BadRequestException('Invalid media path.');
  }
  return { relative, absolute };
}

/**
 * Reads a file of MMU's file server from the upload folder, never over the
 * network.
 */
async function readUploadedFile(filePath: string): Promise<Buffer> {
  return fsp.readFile(uploadedFileLocation(filePath).absolute);
}

/** Id of the IIIF image service of a file of MMU's file server, or null. */
function uploadedImageServiceId(filePath: string): string | null {
  let relative: string;
  try {
    ({ relative } = uploadedFileLocation(filePath));
  } catch {
    return null;
  }
  const parts = relative.split('/');
  if (parts.length !== 2) return null;
  return imageServiceId(parts[0], parts[1]);
}

/** IIIF Image API 3 service of a painting body or thumbnail. */
const imageService = (id: string) => [
  { id, type: 'ImageService3', profile: 'level2' },
];

/** Size of a BMP file, read from its header (sharp does not read BMP). */
async function bmpSize(
  absolute: string,
): Promise<{ width: number; height: number; orientation?: number }> {
  const file = await fsp.open(absolute, 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(26), 0, 26, 0);
    if (bytesRead < 26 || buffer.toString('latin1', 0, 2) !== 'BM') {
      throw new Error('Not a BMP file');
    }
    // OS/2 headers (12 bytes) store 16-bit sizes, the others 32-bit ones;
    // a negative height means rows are stored top-down.
    return buffer.readUInt32LE(14) === 12
      ? { width: buffer.readUInt16LE(18), height: buffer.readUInt16LE(20) }
      : {
          width: buffer.readInt32LE(18),
          height: Math.abs(buffer.readInt32LE(22)),
        };
  } finally {
    await file.close();
  }
}

/**
 * Image service of an uploaded image, with the size the image server
 * reports, or null when the image has none (no image server, format it
 * cannot read, unreadable file). The size is read from the file, as the
 * service's `info.json` gives it: EXIF orientation applied.
 */
async function uploadedImageService(
  filePath: string,
): Promise<{ serviceId: string; width: number; height: number } | null> {
  const serviceId = uploadedImageServiceId(filePath);
  if (!serviceId) return null;
  try {
    const { absolute } = uploadedFileLocation(filePath);
    const { width, height, orientation } = /\.bmp$/i.test(absolute)
      ? await bmpSize(absolute)
      : await sharp(absolute).metadata();
    if (!validSize(width) || !validSize(height)) return null;
    // Orientations 5 to 8 turn the image by a quarter.
    return orientation >= 5
      ? { serviceId, width: height, height: width }
      : { serviceId, width, height };
  } catch (error) {
    // Constant format string: the path comes from the request.
    console.error('Image service skipped for %s: %s', filePath, error.message);
    return null;
  }
}

/**
 * Size of an image. The browser reads it when it shows the preview and
 * sends it; MMU's own files are read from the upload folder. The server
 * never downloads an image (server-side request forgery).
 */
async function imageSize(
  media: CreationMedia,
  filePath: string | null,
): Promise<{ width: number; height: number; contentType: string }> {
  const fromName = imageTypeFromName(media.value) ?? 'image/jpeg';
  if (validSize(media.width) && validSize(media.height)) {
    return { width: media.width, height: media.height, contentType: fromName };
  }
  if (filePath === null) {
    throw new BadRequestException(
      `The size of ${media.value} is unknown: wait for its preview to load in the form, then create again.`,
    );
  }
  const { width, height } = await sharp(
    await readUploadedFile(filePath),
  ).metadata();
  return { width, height, contentType: fromName };
}

/** Finds the type and size of a media from its URL. */
async function resolveMedia(media: CreationMedia): Promise<ResolvedMedia> {
  const filePath = mmuFilePath(media.value);
  // Type checks of MMU's own files go to the internal file server, a
  // constant host on the private network: only it skips the address check.
  const url = filePath === null ? media.value : internalFileUrl(filePath);
  const fetchOptions: MediaFetchOptions =
    filePath === null ? {} : { trustedHost: INTERNAL_FILE_SERVER_HOST };
  if (await isVideo(url, fetchOptions)) {
    const { width, height } = media;
    const duration = Math.round(media.duration);
    const mediaFormat = media.value.split('.').pop();
    return {
      kind: 'video',
      width,
      height,
      duration,
      defaultLabel: 'Raw Item',
      body: {
        id: media.value,
        type: 'Video',
        format: `Video/${mediaFormat}`,
        height,
        width,
        duration,
      },
    };
  }
  if (isYouTubeVideo(url)) {
    const videoId = getYouTubeVideoID(url);
    const youtubeMedia = videoId ? await fetchYouTubeMeta(videoId) : null;
    if (!youtubeMedia) {
      throw new BadRequestException('YouTube video not found.');
    }
    const duration = youtubeMedia.durationSeconds;
    const { width, height } = computeCanvasSize(1500);
    return {
      kind: 'video',
      width,
      height,
      duration,
      defaultLabel: youtubeMedia.title,
      body: {
        id: media.value,
        type: 'Video',
        format: 'video/mp4',
        height,
        width,
        duration,
      },
    };
  }
  if (await isPeerTubeVideo(url, fetchOptions)) {
    const videoId = getPeerTubeVideoID(url);
    if (!videoId) {
      throw new BadRequestException('PeerTube video not found.');
    }
    const peertubeVideoJson = await getPeerTubeVideoDetails(url, videoId);
    const file = peertubeVideoJson.streamingPlaylists?.[0]?.files?.[0];
    const height = file?.height || 480;
    const width = file?.width || 854;
    const duration = peertubeVideoJson.duration;
    return {
      kind: 'video',
      width,
      height,
      duration,
      defaultLabel: 'Peertube Item',
      body: {
        id: media.value,
        type: 'Video',
        format: `Video/MPG`,
        height,
        width,
        duration,
      },
    };
  }
  if (await isImage(url, fetchOptions)) {
    // MMU's own images get a IIIF image service when an image server is
    // configured. The body keeps the file URL, for viewers without
    // image service support.
    const served =
      filePath === null ? null : await uploadedImageService(filePath);
    const { width, height } = served ?? (await imageSize(media, filePath));
    return {
      kind: 'image',
      width,
      height,
      defaultLabel: 'Image Item',
      body: {
        id: media.value,
        type: 'Image',
        format: imageTypeFromName(media.value) ?? 'image/jpeg',
        height,
        width,
        ...(served ? { service: imageService(served.serviceId) } : {}),
      },
    };
  }
  throw new UnsupportedMediaTypeException('media type is not supported');
}

/**
 * Manifest thumbnail: the image the form gives, with its image service when
 * it is one of MMU's images that the image server reads.
 */
export function buildThumbnail(url: string) {
  const format = imageTypeFromName(url);
  const filePath = mmuFilePath(url);
  const serviceId = filePath === null ? null : uploadedImageServiceId(filePath);
  return [
    {
      id: url,
      type: 'Image',
      ...(format ? { format } : {}),
      ...(serviceId ? { service: imageService(serviceId) } : {}),
    },
  ];
}

@Injectable()
export class MediaInterceptor implements NestInterceptor {
  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();
    const { manifestMedias, title, manifestThumbnail } = request.body;
    if (!manifestMedias || !Array.isArray(manifestMedias)) {
      throw new BadRequestException(
        'Manifest media items are required and must be an array.',
      );
    }

    if (!title) {
      throw new BadRequestException('Manifest title is required.');
    }
    const label = serializeToValidUrl(title);
    // The folder is always a new random one: a hash sent by the client is
    // never used, so a creation cannot write into another manifest's folder.
    const hash = generateRandomFolderName();
    const manifestBase = uploadedFileUrl(hash, `${label}.json`);
    // Create the initial structure for the manifest
    const thumbnailUrl =
      typeof manifestThumbnail === 'string' ? manifestThumbnail.trim() : '';
    const manifestToCreate = {
      '@context': 'https://iiif.io/api/presentation/3/context.json',
      id: `${manifestBase}/`,
      type: 'Manifest',
      label: { en: [title] },
      ...(thumbnailUrl ? { thumbnail: buildThumbnail(thumbnailUrl) } : {}),
      items: [],
    };

    const canvases = manifestMedias as CreationCanvas[];
    for (const [index, canvas] of canvases.entries()) {
      const medias = Array.isArray(canvas?.media) ? canvas.media : [];
      const layers: (ResolvedMedia & { label?: string })[] = [];
      for (const media of medias) {
        try {
          layers.push({ ...(await resolveMedia(media)), label: media.label });
        } catch (error) {
          console.error('error details:', error.detail ?? error);
          throw new BadRequestException(
            `Error fetching media: ${error.message}`,
          );
        }
      }
      manifestToCreate.items.push(
        buildCanvas(manifestBase, index + 1, {
          label: canvas.label,
          layers,
        }),
      );
    }

    request.body.processedManifest = manifestToCreate;
    request.body.hash = hash;
    request.generatedManifestHash = hash;
    return next.handle();
  }
}
