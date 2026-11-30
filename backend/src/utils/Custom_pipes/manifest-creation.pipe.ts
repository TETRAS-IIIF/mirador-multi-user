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
} from './utils';
import { generateAlphanumericSHA1Hash } from '../hashGenerator';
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

/** Finds the type and size of a media from its URL. */
async function resolveMedia(media: CreationMedia): Promise<ResolvedMedia> {
  const url = media.value.replace(
    /^(http|https):\/\/localhost:\d+\//,
    '$1://caddy/',
  );
  if (await isVideo(url)) {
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
  if (await isPeerTubeVideo(url)) {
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
  if (await isImage(url)) {
    const response = await fetch(`${url}`, { method: 'GET' });
    const mediaBuffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get('Content-Type');
    const { width, height } = await sharp(mediaBuffer).metadata();
    return {
      kind: 'image',
      width,
      height,
      defaultLabel: 'Image Item',
      body: {
        id: media.value,
        type: 'Image',
        format: `Image/${contentType}`,
        height,
        width,
      },
    };
  }
  throw new UnsupportedMediaTypeException('media type is not supported');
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
    const hash = generateAlphanumericSHA1Hash(
      `${label}${Date.now().toString()}`,
    );
    const manifestBase = `${process.env.CADDY_URL}/${hash}/${label}.json`;
    // Create the initial structure for the manifest
    let manifestToCreate = {
      '@context': 'https://iiif.io/api/presentation/3/context.json',
      id: `${manifestBase}/`,
      type: 'Manifest',
      label: { en: [title] },
      items: [],
      thumbnail: {},
    };

    if (manifestThumbnail.length > 0) {
      manifestToCreate = {
        ...manifestToCreate,
        thumbnail: {
          ['@id']: manifestThumbnail,
          service: {
            ['@context']: manifestThumbnail,
            ['@id']: manifestThumbnail,
            profile: manifestThumbnail,
          },
        },
      };
    }

    const canvases = manifestMedias as CreationCanvas[];
    for (const [index, canvas] of canvases.entries()) {
      const medias = Array.isArray(canvas?.media) ? canvas.media : [];
      const layers: (ResolvedMedia & { label?: string })[] = [];
      for (const media of medias) {
        try {
          layers.push({ ...(await resolveMedia(media)), label: media.label });
        } catch (error) {
          console.error('error details:', error);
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
    return next.handle();
  }
}
