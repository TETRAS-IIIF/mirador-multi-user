/* eslint-disable @typescript-eslint/no-explicit-any -- stored IIIF JSON is untyped */
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { isRawVideo } from '../../media/utils/utils';
import type {
  IIIFCanvases,
  MediaField,
} from '../component/ManifestCreationForm';
import { emptyMedia, newCanvasId } from './canvasLayers.ts';
import { manifestLabel } from './iiifManifest.ts';

/**
 * The canvases of a manifest stored in MMU, for the canvas editor, and
 * back. The editor only models what the creation form knows: order, label
 * and media of each canvas. Everything else of a stored canvas (its `id`,
 * which annotations are attached to, other annotation pages, extra
 * properties) is kept as it was.
 */

/** A canvas as stored, and how the editor first showed it. */
export interface StoredCanvas {
  json: Record<string, any>;
  label: string;
  media: MediaField[];
}

export interface CanvasEditorModel {
  /** The canvases as the editor first shows them. */
  canvases: IIIFCanvases[];
  /** Stored canvas of each editor canvas, by editor id. */
  stored: Record<string, StoredCanvas>;
  /** Ids of every stored canvas, to never reuse one for a new canvas. */
  storedIds: string[];
}

/** A media resolved by MMU (`POST /manifest/:id/canvas-media`). */
export interface ResolvedCanvasMedia {
  kind: 'image' | 'video';
  body: Record<string, any>;
  width: number;
  height: number;
  duration?: number;
  /** Canvas label used when the editor gives none. */
  defaultLabel: string;
  label?: string;
}

export type ResolveMedia = (
  media: MediaField[],
) => Promise<ResolvedCanvasMedia[]>;

const asArray = (value: unknown): any[] =>
  Array.isArray(value) ? value : value == null ? [] : [value];

const idOf = (value: any): string | undefined => {
  const id = value?.id ?? value?.['@id'];
  return typeof id === 'string' ? id : undefined;
};

const numberOr = (...values: unknown[]) =>
  values.find((v): v is number => typeof v === 'number' && v > 0);

/** Where the painting annotation of a canvas is: page and item index. */
const paintingOf = (
  canvas: any,
): { page: number; item: number; annotation: any } | null => {
  const pages = asArray(canvas?.items);
  for (const [page, annotationPage] of pages.entries()) {
    const items = asArray(annotationPage?.items);
    const item = items.findIndex((a) => a?.motivation === 'painting');
    if (item >= 0) return { page, item, annotation: items[item] };
  }
  const first = asArray(pages[0]?.items)[0];
  return first ? { page: 0, item: 0, annotation: first } : null;
};

/** The bodies painted on a canvas: one, or the layers of a `Choice`. */
const bodiesOf = (canvas: any): { bodies: any[]; choice: boolean } => {
  const body = paintingOf(canvas)?.annotation?.body;
  const first = asArray(body)[0];
  if (first?.type === 'Choice')
    return { bodies: asArray(first.items), choice: true };
  return { bodies: asArray(body), choice: false };
};

const mediaTypeOf = (body: any): MEDIA_TYPES | undefined => {
  const type = String(body?.type ?? body?.['@type'] ?? '').toLowerCase();
  if (type.includes('image')) return MEDIA_TYPES.IMAGE;
  if (type.includes('video') || type.includes('sound'))
    return MEDIA_TYPES.VIDEO;
  return undefined;
};

/** The media of a stored canvas, as the creation form models them. */
const mediaOfCanvas = (canvas: any, editorId: string): MediaField[] => {
  const { bodies, choice } = bodiesOf(canvas);
  const media = bodies.map((body, index): MediaField => {
    const value = idOf(body) ?? '';
    const type = mediaTypeOf(body);
    const thumbnail = idOf(asArray(canvas?.thumbnail)[0]);
    return {
      title: `media-${editorId}-${index + 1}`,
      value,
      type,
      thumbnailUrl:
        type === MEDIA_TYPES.IMAGE
          ? value
          : type === MEDIA_TYPES.VIDEO && !isRawVideo(value)
            ? thumbnail
            : undefined,
      width: numberOr(body?.width, canvas?.width),
      height: numberOr(body?.height, canvas?.height),
      duration: numberOr(body?.duration, canvas?.duration),
      ...(choice ? { label: manifestLabel(body) ?? '' } : {}),
    };
  });
  return media.length ? media : [emptyMedia(`media-${editorId}-1`)];
};

/** Reads the canvases of a stored manifest (IIIF Presentation 3). */
export const canvasesFromManifest = (
  manifest: Record<string, any>,
): CanvasEditorModel => {
  const stored: Record<string, StoredCanvas> = {};
  const items = asArray(manifest?.items);
  const canvases = items.map((json): IIIFCanvases => {
    const id = newCanvasId();
    const label = manifestLabel(json) ?? '';
    const media = mediaOfCanvas(json, id);
    stored[id] = { json, label, media };
    return { id, label, media };
  });
  return {
    canvases,
    stored,
    storedIds: items.map(idOf).filter((id): id is string => !!id),
  };
};

/** What the save compares: media URLs and layer labels, in order. */
const mediaSignature = (media: MediaField[]) =>
  JSON.stringify(media.map((m) => [m.value, m.label ?? '']));

/** What the user can change, to tell whether the editor holds edits. */
export const editorSignature = (canvases: IIIFCanvases[]) =>
  JSON.stringify(
    canvases.map((c) => [c.id, c.label ?? '', mediaSignature(c.media)]),
  );

/** Stored canvases the editor no longer has: their IIIF id and label. */
export const removedCanvases = (
  model: CanvasEditorModel,
  canvases: IIIFCanvases[],
): { id: string; label: string }[] => {
  const kept = new Set(canvases.map((c) => c.id));
  // An id still used by a kept canvas keeps its annotations.
  const keptIds = new Set(
    canvases
      .map((c) => (c.id ? idOf(model.stored[c.id]?.json) : undefined))
      .filter(Boolean),
  );
  const seen = new Set<string>();
  return Object.entries(model.stored).flatMap(([editorId, stored]) => {
    const id = idOf(stored.json);
    if (kept.has(editorId) || !id || keptIds.has(id) || seen.has(id)) return [];
    seen.add(id);
    return [{ id, label: stored.label }];
  });
};

/** A canvas that is new, or whose media changed, needs every media set. */
export const canvasesMissingMedia = (
  model: CanvasEditorModel,
  canvases: IIIFCanvases[],
) =>
  canvases.filter((canvas) => {
    const stored = canvas.id ? model.stored[canvas.id] : undefined;
    if (stored && mediaSignature(stored.media) === mediaSignature(canvas.media))
      return false;
    return canvas.media.some((m) => !m.value.trim());
  });

/**
 * Next ids for new canvases, in the pattern of the stored ones
 * (`<manifest>/canvas/<n>`), never reusing an id: annotations attached to a
 * removed canvas must not show up on a new one.
 */
const canvasIdFactory = (
  manifest: Record<string, any>,
  storedIds: string[],
) => {
  const pattern = /^(.*\/canvas\/)(\d+)$/;
  const match = storedIds.map((id) => id.match(pattern)).find(Boolean);
  const prefix =
    match?.[1] ?? `${(idOf(manifest) ?? '').replace(/\/+$/, '')}/canvas/`;
  const taken = new Set(storedIds);
  let next =
    Math.max(
      0,
      ...storedIds
        .filter((id) => id.startsWith(prefix))
        .map((id) => Number(id.slice(prefix.length)))
        .filter(Number.isInteger),
    ) + 1;
  return () => {
    while (taken.has(`${prefix}${next}`)) next++;
    const id = `${prefix}${next}`;
    taken.add(id);
    return id;
  };
};

/** The painting body: one media, or a `Choice` of image layers. */
const paintingBody = (layers: ResolvedCanvasMedia[]) =>
  layers.length === 1
    ? layers[0].body
    : {
        type: 'Choice',
        items: layers.map((layer, index) => ({
          ...layer.body,
          label: { en: [layer.label?.trim() || `Layer ${index + 1}`] },
        })),
      };

/** Canvas size and duration: those of the default layer. */
const canvasSize = (first: ResolvedCanvasMedia) => ({
  width: first.width,
  height: first.height,
  ...(first.duration !== undefined ? { duration: first.duration } : {}),
});

/** A new canvas, built as MMU's creation form builds it. */
const newStoredCanvas = (
  id: string,
  label: string,
  layers: ResolvedCanvasMedia[],
) => ({
  id,
  type: 'Canvas',
  ...canvasSize(layers[0]),
  label: { en: [label || layers[0].defaultLabel] },
  items: [
    {
      id: `${id}/annotation-page/1`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${id}/annotation/1`,
          type: 'Annotation',
          motivation: 'painting',
          target: id,
          body: paintingBody(layers),
        },
      ],
    },
  ],
});

/**
 * A new label in the canvas's own form: the language it was written in is
 * replaced, other languages are kept. An empty label removes it.
 */
const withLabel = (json: Record<string, any>, label: string, old: string) => {
  const copy = { ...json };
  if (!label) {
    delete copy.label;
    return copy;
  }
  const current = json.label;
  if (current && typeof current === 'object' && !Array.isArray(current)) {
    if (!('@value' in current)) {
      const languages = Object.keys(current);
      const language =
        languages.find(
          (lang) => manifestLabel({ label: { [lang]: current[lang] } }) === old,
        ) ?? (languages.includes('en') ? 'en' : (languages[0] ?? 'en'));
      copy.label = { ...current, [language]: [label] };
      return copy;
    }
  }
  copy.label = typeof current === 'string' ? label : { en: [label] };
  return copy;
};

/** A stored canvas with new media: same id, pages and other properties. */
const withMedia = (
  json: Record<string, any>,
  layers: ResolvedCanvasMedia[],
): Record<string, any> => {
  const copy: Record<string, any> = { ...json, ...canvasSize(layers[0]) };
  if (layers[0].duration === undefined) delete copy.duration;
  const body = paintingBody(layers);
  const painting = paintingOf(json);
  if (!painting) {
    const id = idOf(json) ?? '';
    const page = newStoredCanvas(id, '', layers).items[0];
    copy.items = [page, ...asArray(json.items)];
    return copy;
  }
  copy.items = asArray(json.items).map((page, p) =>
    p !== painting.page
      ? page
      : {
          ...page,
          items: asArray(page.items).map((annotation, a) =>
            a === painting.item ? { ...annotation, body } : annotation,
          ),
        },
  );
  return copy;
};

/** A stored body of the canvas, reused when its media is kept. */
const storedLayer = (
  stored: StoredCanvas,
  media: MediaField,
): ResolvedCanvasMedia | null => {
  const { bodies } = bodiesOf(stored.json);
  const body = bodies.find((b) => idOf(b) === media.value);
  if (!body) return null;
  const width = numberOr(body.width, stored.json.width) ?? 0;
  const height = numberOr(body.height, stored.json.height) ?? 0;
  const duration = numberOr(body.duration, stored.json.duration);
  return {
    kind: mediaTypeOf(body) === MEDIA_TYPES.VIDEO ? 'video' : 'image',
    body,
    width,
    height,
    ...(duration !== undefined ? { duration } : {}),
    defaultLabel: stored.label,
    label: media.label,
  };
};

/**
 * The manifest with the editor's canvases, in the editor's order. Canvases
 * whose media did not change are kept as stored (label updated); changed
 * media keep their stored body when their URL is the same, and new ones are
 * resolved by MMU (`resolve`), as the creation form does.
 */
export const manifestWithCanvases = async (
  manifest: Record<string, any>,
  model: CanvasEditorModel,
  canvases: IIIFCanvases[],
  resolve: ResolveMedia,
): Promise<Record<string, any>> => {
  const nextId = canvasIdFactory(manifest, model.storedIds);
  const items: Record<string, any>[] = [];
  for (const canvas of canvases) {
    const stored = canvas.id ? model.stored[canvas.id] : undefined;
    const label = (canvas.label ?? '').trim();
    if (
      stored &&
      mediaSignature(stored.media) === mediaSignature(canvas.media)
    ) {
      items.push(
        label === stored.label
          ? stored.json
          : withLabel(stored.json, label, stored.label),
      );
      continue;
    }
    const reused = canvas.media.map((m) =>
      stored ? storedLayer(stored, m) : null,
    );
    const toResolve = canvas.media.filter((_, i) => !reused[i]);
    const resolved = toResolve.length ? await resolve(toResolve) : [];
    let next = 0;
    const layers = reused.map(
      (layer, i) =>
        layer ?? { ...resolved[next++], label: canvas.media[i].label },
    );
    if (layers.length > 1 && layers.some((l) => l.kind !== 'image')) {
      throw new Error('Layers are only supported for images.');
    }
    if (stored) {
      const json = withMedia(stored.json, layers);
      items.push(
        label === stored.label ? json : withLabel(json, label, stored.label),
      );
    } else {
      items.push(newStoredCanvas(nextId(), label, layers));
    }
  }
  return { ...manifest, items };
};
