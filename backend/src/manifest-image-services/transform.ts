/***********************************************************
 * Adds IIIF image services to the images of a manifest made before the
 * image server existed. Pure functions: no file, no network, no database.
 *
 * Only painting bodies (IIIF 3) or image resources (IIIF 2) whose URL is a
 * file of MMU's file server change. Ids (manifest, canvases, annotations,
 * bodies) and every other URL stay as they are: annotations, workspaces
 * and snapshots point at them.
 **********************************************************/
import { imageServiceId } from '../utils/upload-urls';
import { imageTypeFromName, validSize } from '../utils/uploaded-image';

/** Why an image gets no service. */
export type ImageSkipReason =
  | 'external-image'
  | 'unsupported-format'
  | 'name-with-tilde'
  | 'file-missing'
  | 'file-unreadable'
  | 'has-other-service';

/**
 * What the migration knows about an image URL: `ok` with the file's
 * location and size, or the reason it gets no service.
 */
export interface ImageResolution {
  ok: boolean;
  reason?: ImageSkipReason;
  hash?: string;
  fileName?: string;
  width?: number;
  height?: number;
}

/** Location of an uploaded file in the upload folder. */
export interface UploadLocation {
  hash: string;
  fileName: string;
}

/** Changes made to one manifest JSON. */
export interface ManifestChanges {
  servicesAdded: number;
  sizesSet: number;
  formatsFixed: number;
  thumbnailFixed: boolean;
  /** Images left without a new service, by reason. */
  skipped: Partial<Record<ImageSkipReason | 'already-migrated', number>>;
}

export type PresentationVersion = 2 | 3;

const IIIF_IMAGE_2_CONTEXT = 'http://iiif.io/api/image/2/context.json';
const IIIF_IMAGE_2_LEVEL2 = 'http://iiif.io/api/image/2/level2.json';

/**
 * Hash and decoded file name of a URL of MMU's file server, or null when
 * the URL is not `<base>/<hash>/<file>` for one of the given base URLs
 * (current CADDY_URL and the older ones). Query and fragment are ignored.
 */
export function uploadLocation(
  url: unknown,
  baseUrls: string[],
): UploadLocation | null {
  if (typeof url !== 'string') return null;
  for (const base of baseUrls) {
    if (!base || !url.startsWith(`${base}/`)) continue;
    const rest = url.slice(base.length + 1).split(/[?#]/)[0];
    const parts = rest.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    let fileName: string;
    try {
      fileName = decodeURIComponent(parts[1]);
    } catch {
      fileName = parts[1];
    }
    const hash = parts[0];
    if (hash === '.' || hash === '..' || /[\\]/.test(hash)) return null;
    if (fileName === '.' || fileName === '..' || /[/\\]/.test(fileName)) {
      return null;
    }
    return { hash, fileName };
  }
  return null;
}

/** IIIF Presentation version of a manifest, or null when unknown. */
export function presentationVersion(manifest: any): PresentationVersion | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const contexts = [manifest['@context']].flat().map(String);
  if (contexts.some((c) => c.includes('iiif.io/api/presentation/3'))) return 3;
  if (contexts.some((c) => c.includes('iiif.io/api/presentation/2'))) return 2;
  if (Array.isArray(manifest.items) && manifest.type === 'Manifest') return 3;
  if (Array.isArray(manifest.sequences)) return 2;
  return null;
}

const asArray = (value: unknown): any[] =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? value
      : [value];

/** True when one of the services is a IIIF image service. */
function hasImageService(service: unknown): boolean {
  return asArray(service).some((s) => {
    if (!s || typeof s !== 'object') return false;
    const type = String(s.type ?? s['@type'] ?? '');
    if (/^(iiif:)?ImageService[123]$/.test(type)) return true;
    const context = [s['@context']].flat().map(String);
    if (context.some((c) => c.includes('iiif.io/api/image'))) return true;
    return asArray(s.profile).some(
      (p) => typeof p === 'string' && p.includes('iiif.io/api/image'),
    );
  });
}

/** True when the service is the one this migration adds. */
function hasService(service: unknown, id: string): boolean {
  return asArray(service).some(
    (s) => s && typeof s === 'object' && (s.id === id || s['@id'] === id),
  );
}

/** A IIIF image service of the given Image API version. */
export function imageServiceFor(id: string, version: PresentationVersion) {
  return version === 3
    ? [{ id, type: 'ImageService3', profile: 'level2' }]
    : {
        '@context': IIIF_IMAGE_2_CONTEXT,
        '@id': id,
        profile: IIIF_IMAGE_2_LEVEL2,
      };
}

/** Image bodies of the painting annotations of a IIIF 3 manifest. */
function paintedImagesV3(manifest: any): any[] {
  const bodies: any[] = [];
  const addBody = (body: any) => {
    for (const item of asArray(body)) {
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'Choice') addBody(item.items);
      else if (item.type === 'Image') bodies.push(item);
    }
  };
  for (const canvas of asArray(manifest.items)) {
    for (const page of asArray(canvas?.items)) {
      for (const annotation of asArray(page?.items)) {
        if (annotation?.motivation !== 'painting') continue;
        addBody(annotation.body);
      }
    }
  }
  return bodies;
}

/** Image resources of the painting annotations of a IIIF 2 manifest. */
function paintedImagesV2(manifest: any): any[] {
  const resources: any[] = [];
  const addResource = (resource: any) => {
    for (const item of asArray(resource)) {
      if (!item || typeof item !== 'object') continue;
      if (item['@type'] === 'oa:Choice') {
        addResource(item.default);
        addResource(item.item);
      } else if (
        item['@type'] === 'dctypes:Image' ||
        (item['@type'] === undefined && typeof item['@id'] === 'string')
      ) {
        resources.push(item);
      }
    }
  };
  for (const sequence of asArray(manifest.sequences)) {
    for (const canvas of asArray(sequence?.canvases)) {
      for (const image of asArray(canvas?.images)) {
        if (image?.motivation && image.motivation !== 'sc:painting') continue;
        addResource(image?.resource);
      }
    }
  }
  return resources;
}

/** Painted images of a manifest, with the key holding their URL. */
function paintedImages(
  manifest: any,
  version: PresentationVersion,
): { image: any; idKey: 'id' | '@id' }[] {
  return version === 3
    ? paintedImagesV3(manifest).map((image) => ({ image, idKey: 'id' }))
    : paintedImagesV2(manifest).map((image) => ({ image, idKey: '@id' }));
}

/**
 * The fake thumbnail older MMU versions wrote: `{}`, or
 * `{ "@id": url, service: { "@context": url, "@id": url, profile: url } }`.
 */
function isFakeThumbnail(thumbnail: any): boolean {
  if (!thumbnail || typeof thumbnail !== 'object' || Array.isArray(thumbnail)) {
    return false;
  }
  if (Object.keys(thumbnail).length === 0) return true;
  const url = thumbnail['@id'];
  const service = thumbnail.service;
  return (
    typeof url === 'string' &&
    service &&
    typeof service === 'object' &&
    !Array.isArray(service) &&
    service['@context'] === url &&
    !hasImageService(service)
  );
}

/** Every URL the migration may need to know about in a manifest. */
export function imageUrls(manifest: any): string[] {
  const version = presentationVersion(manifest);
  if (!version) return [];
  const urls = paintedImages(manifest, version)
    .map(({ image, idKey }) => image[idKey])
    .filter((url) => typeof url === 'string');
  if (version === 3 && isFakeThumbnail(manifest.thumbnail)) {
    const url = manifest.thumbnail['@id'];
    if (typeof url === 'string') urls.push(url);
  }
  return [...new Set(urls)];
}

const isImageMimeType = (format: unknown) =>
  typeof format === 'string' && /^image\/[a-z0-9.+-]+$/.test(format);

/**
 * Adds image services to a manifest, in place. `resolve` gives what is
 * known about each URL (see `imageUrls`); `imageServerUrl` is the base URL
 * of the image server. Returns what changed; nothing changes when the
 * manifest was already migrated.
 */
export function addImageServices(
  manifest: any,
  resolve: (url: string) => ImageResolution | undefined,
  imageServerUrl: string,
): ManifestChanges {
  const changes: ManifestChanges = {
    servicesAdded: 0,
    sizesSet: 0,
    formatsFixed: 0,
    thumbnailFixed: false,
    skipped: {},
  };
  const skip = (reason: keyof ManifestChanges['skipped']) => {
    changes.skipped[reason] = (changes.skipped[reason] ?? 0) + 1;
  };
  const version = presentationVersion(manifest);
  if (!version) return changes;

  for (const { image, idKey } of paintedImages(manifest, version)) {
    const url = image[idKey];
    const resolution = typeof url === 'string' ? resolve(url) : undefined;
    if (
      !resolution ||
      (!resolution.ok && resolution.reason === 'external-image')
    ) {
      skip('external-image');
      continue;
    }
    // MMU's files only: `Image/image/jpeg` (older MMU) becomes `image/jpeg`.
    if (image.format !== undefined && !isImageMimeType(image.format)) {
      const mime = imageTypeFromName(resolution.fileName ?? url);
      if (mime) {
        image.format = mime;
        changes.formatsFixed += 1;
      }
    }
    if (!resolution.ok) {
      skip(resolution.reason ?? 'file-unreadable');
      continue;
    }
    if (!validSize(image.width) || !validSize(image.height)) {
      image.width = resolution.width;
      image.height = resolution.height;
      changes.sizesSet += 1;
    }
    const serviceId = imageServiceId(
      resolution.hash,
      resolution.fileName,
      version,
      imageServerUrl,
    );
    if (!serviceId) {
      skip(
        resolution.fileName.includes('~')
          ? 'name-with-tilde'
          : 'unsupported-format',
      );
    } else if (hasService(image.service, serviceId)) {
      skip('already-migrated');
    } else if (hasImageService(image.service)) {
      skip('has-other-service');
    } else {
      image.service =
        image.service === undefined
          ? imageServiceFor(serviceId, version)
          : [
              ...asArray(image.service),
              ...asArray(imageServiceFor(serviceId, version)),
            ];
      changes.servicesAdded += 1;
    }
  }

  if (version === 3 && isFakeThumbnail(manifest.thumbnail)) {
    const url = manifest.thumbnail['@id'];
    if (typeof url !== 'string') {
      delete manifest.thumbnail;
    } else {
      const resolution = resolve(url);
      const format = imageTypeFromName(url);
      const serviceId =
        resolution?.ok === true
          ? imageServiceId(
              resolution.hash,
              resolution.fileName,
              3,
              imageServerUrl,
            )
          : null;
      manifest.thumbnail = [
        {
          id: url,
          type: 'Image',
          ...(format ? { format } : {}),
          ...(serviceId ? { service: imageServiceFor(serviceId, 3) } : {}),
        },
      ];
    }
    changes.thumbnailFixed = true;
  }
  return changes;
}

/** True when the manifest changed. */
export const hasChanges = (changes: ManifestChanges) =>
  changes.servicesAdded > 0 ||
  changes.sizesSet > 0 ||
  changes.formatsFixed > 0 ||
  changes.thumbnailFixed;
