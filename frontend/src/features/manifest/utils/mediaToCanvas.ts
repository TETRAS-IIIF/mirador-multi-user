import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';
import type { Media } from '../../media/types/types.ts';
import { isRawVideo } from '../../media/utils/utils';
import type { IIIFCanvases } from '../component/ManifestCreationForm';
import { newCanvasId } from './canvasLayers.ts';

/**
 * Drag data type of a media dragged from the Media panel: JSON of
 * `DraggedMedia`. A plain URL (text/uri-list) is accepted as well.
 */
export const MEDIA_DRAG_TYPE = 'application/x-mmu-media';

export interface DraggedMedia {
  id?: number;
  title: string;
  url: string;
  type?: MEDIA_TYPES;
  thumbnailUrl?: string;
}

/** A canvas label from a file name: "p01.jpg" gives "p01". */
export const labelFromFileName = (name: string): string => {
  const base = name.split('/').pop() ?? name;
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).trim();
};

/** The media's link: on MMU's file server, or the external URL. */
export const mediaFileUrl = (media: Pick<Media, 'path' | 'hash' | 'url'>) =>
  media.path ? hostedFileUrl(media) : `${media.url}`;

/** Only images and videos can be shown on a canvas. */
export const canBeOnCanvas = (media: Pick<Media, 'mediaTypes'>) =>
  media.mediaTypes === MEDIA_TYPES.IMAGE ||
  media.mediaTypes === MEDIA_TYPES.VIDEO;

export const draggedMediaOf = (media: Media): DraggedMedia => ({
  id: media.id,
  title: media.title,
  url: mediaFileUrl(media),
  type: media.mediaTypes,
  thumbnailUrl: media.thumbnailUrl,
});

/** The canvas media for a media of the library or a dropped one. */
export const canvasMediaOf = (media: DraggedMedia, title: string) => {
  const isVideo = media.type === MEDIA_TYPES.VIDEO;
  return {
    title,
    value: media.url,
    type: media.type,
    // A raw video file has no thumbnail: the form plays it to read its
    // size and duration.
    thumbnailUrl: isVideo
      ? isRawVideo(media.url)
        ? undefined
        : media.thumbnailUrl
      : media.url,
  };
};

/** One canvas showing one media, labelled after it. */
export const canvasFromMedia = (media: DraggedMedia): IIIFCanvases => {
  const id = newCanvasId();
  return {
    id,
    sourceMediaId: media.id,
    label: labelFromFileName(media.title),
    media: [canvasMediaOf(media, `media-${id}`)],
  };
};

/** Reads the media dragged from the Media panel, or a dragged URL. */
export const readDraggedMedia = (
  dataTransfer: DataTransfer | null,
): DraggedMedia | null => {
  if (!dataTransfer) return null;
  const json = dataTransfer.getData(MEDIA_DRAG_TYPE);
  if (json) {
    try {
      const parsed = JSON.parse(json) as DraggedMedia;
      if (parsed && typeof parsed.url === 'string' && parsed.url) return parsed;
    } catch {
      // Not ours: fall back to the URL.
    }
  }
  const url = (dataTransfer.getData('text/uri-list') || '')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith('#'));
  if (url && /^https?:\/\//.test(url))
    return { title: labelFromFileName(url), url };
  return null;
};

/** True when a drag may carry a media (from the panel or a link). */
export const isMediaDrag = (dataTransfer: DataTransfer | null) =>
  !!dataTransfer &&
  Array.from(dataTransfer.types).some(
    (type) => type === MEDIA_DRAG_TYPE || type === 'text/uri-list',
  );
