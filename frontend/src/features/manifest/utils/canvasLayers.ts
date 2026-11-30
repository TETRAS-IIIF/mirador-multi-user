import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import type {
  IIIFCanvases,
  MediaField,
} from '../component/ManifestCreationForm';

/**
 * Pure helpers for the canvases of the creation form. A canvas holds one
 * media, or several image layers saved as a IIIF `Choice`; the first media
 * is the default layer. Every helper returns new arrays: no mutation.
 */

export const emptyMedia = (title: string): MediaField => ({
  title,
  value: '',
  type: undefined,
});

export const newCanvas = (canvases: IIIFCanvases[]): IIIFCanvases[] => [
  ...canvases,
  { media: [emptyMedia(`media-${canvases.length + 1}`)] },
];

export const removeCanvas = (
  canvases: IIIFCanvases[],
  canvasIndex: number,
): IIIFCanvases[] => canvases.filter((_, i) => i !== canvasIndex);

const updateCanvas = (
  canvases: IIIFCanvases[],
  canvasIndex: number,
  update: (canvas: IIIFCanvases) => IIIFCanvases,
): IIIFCanvases[] =>
  canvases.map((canvas, i) => (i === canvasIndex ? update(canvas) : canvas));

export const setCanvasLabel = (
  canvases: IIIFCanvases[],
  canvasIndex: number,
  label: string,
) => updateCanvas(canvases, canvasIndex, (c) => ({ ...c, label }));

export const setMedia = (
  canvases: IIIFCanvases[],
  canvasIndex: number,
  mediaIndex: number,
  media: MediaField,
) =>
  updateCanvas(canvases, canvasIndex, (c) => ({
    ...c,
    media: c.media.map((m, i) => (i === mediaIndex ? media : m)),
  }));

export const addLayer = (canvases: IIIFCanvases[], canvasIndex: number) =>
  updateCanvas(canvases, canvasIndex, (c) => ({
    ...c,
    media: [
      ...c.media,
      emptyMedia(`media-${canvasIndex + 1}-${c.media.length + 1}`),
    ],
  }));

export const removeLayer = (
  canvases: IIIFCanvases[],
  canvasIndex: number,
  mediaIndex: number,
) =>
  updateCanvas(canvases, canvasIndex, (c) =>
    c.media.length <= 1
      ? c
      : { ...c, media: c.media.filter((_, i) => i !== mediaIndex) },
  );

/** Moves a layer; moving one to position 0 makes it the default. */
export const moveLayer = (
  canvases: IIIFCanvases[],
  canvasIndex: number,
  from: number,
  to: number,
) =>
  updateCanvas(canvases, canvasIndex, (c) => {
    if (to < 0 || to >= c.media.length || from === to) return c;
    const media = [...c.media];
    const [moved] = media.splice(from, 1);
    media.splice(to, 0, moved);
    return { ...c, media };
  });

export const makeDefaultLayer = (
  canvases: IIIFCanvases[],
  canvasIndex: number,
  mediaIndex: number,
) => moveLayer(canvases, canvasIndex, mediaIndex, 0);

/** Layers are images only: a canvas with a video cannot get more. */
export const canAddLayer = (canvas: IIIFCanvases) =>
  canvas.media.every(
    (m) => m.type === undefined || m.type === MEDIA_TYPES.IMAGE,
  );
