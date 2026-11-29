// Find what an annotation points at (canvas, region, time range) and the
// picture of that canvas, so the annotations table can preview the region.

import { Project } from '../projects/types/types';

export type ShapeTag =
  'path' | 'rect' | 'circle' | 'ellipse' | 'line' | 'polygon' | 'polyline';

/** One SVG shape, reduced to its geometry: no styles, no scripts, no links. */
export interface RegionShape {
  tag: ShapeTag;
  attrs: Record<string, string>;
}

export interface Xywh {
  x: number;
  y: number;
  w: number;
  h: number;
  percent: boolean;
}

export interface AnnotationRegion {
  canvasId?: string;
  manifestId?: string;
  shapes: RegionShape[];
  xywh?: Xywh;
  time?: { start: number; end?: number };
}

export interface CanvasPreview {
  width?: number;
  height?: number;
  imageUrl?: string;
  isTimeBased: boolean;
}

const SHAPE_ATTRS: Record<ShapeTag, string[]> = {
  path: ['d'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polygon: ['points'],
  polyline: ['points'],
};

// Same elements Mirador draws from an SvgSelector (svgShapesToPath.js).
const SHAPE_SELECTOR = Object.keys(SHAPE_ATTRS).join(', ');

const PREVIEW_SIZE = 400;

const asArray = <T>(value: T | T[] | undefined | null): T[] => {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
};

const idOf = (value: any): string | undefined => {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  return value.id ?? value['@id'];
};

const withoutFragment = (uri: string) => uri.split('#')[0];

/** Keep only the shapes of an SVG selector, with their geometry attributes. */
export const parseSvgShapes = (svg: string): RegionShape[] => {
  if (!svg || typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return [];

  return Array.from(doc.querySelectorAll(SHAPE_SELECTOR)).map((element) => {
    const tag = element.tagName.toLowerCase() as ShapeTag;
    const attrs: Record<string, string> = {};
    SHAPE_ATTRS[tag].forEach((name) => {
      const value = element.getAttribute(name);
      if (value !== null) attrs[name] = value;
    });
    return { tag, attrs };
  });
};

/** `xywh=1,2,3,4`, `xywh=pixel:…` or `xywh=percent:…` in a media fragment. */
export const parseXywh = (fragment: string): Xywh | undefined => {
  const match =
    /xywh=(pixel:|percent:)?([\d.]+),([\d.]+),([\d.]+),([\d.]+)/.exec(fragment);
  if (!match) return undefined;
  const [x, y, w, h] = match.slice(2).map(Number);
  if ([x, y, w, h].some((n) => !Number.isFinite(n))) return undefined;
  return { x, y, w, h, percent: match[1] === 'percent:' };
};

/** `t=10,20` or `t=10` in a media fragment, in seconds. */
export const parseTime = (
  fragment: string,
): AnnotationRegion['time'] | undefined => {
  const match = /(?:^|[#&])t=(?:npt:)?([\d.]+)(?:,([\d.]+))?/.exec(fragment);
  if (!match) return undefined;
  const start = Number(match[1]);
  const end = match[2] !== undefined ? Number(match[2]) : undefined;
  if (!Number.isFinite(start)) return undefined;
  return { start, end: Number.isFinite(end) ? end : undefined };
};

/** Read the canvas, shapes, rectangle and time range an annotation targets. */
export const getAnnotationRegion = (anno: {
  target?: any;
  maeData?: { target?: { svg?: string } };
}): AnnotationRegion => {
  const target = asArray(anno.target)[0];
  const region: AnnotationRegion = { shapes: [] };
  const fragments: string[] = [];
  let svg: string | undefined;

  if (typeof target === 'string') {
    region.canvasId = withoutFragment(target);
    fragments.push(target);
  } else if (target && typeof target === 'object') {
    const source = target.source ?? target.full;
    const sourceId = idOf(source) ?? idOf(target);
    if (sourceId) {
      region.canvasId = withoutFragment(sourceId);
      fragments.push(sourceId);
    }
    region.manifestId = idOf(source?.partOf?.[0] ?? source?.partOf);

    asArray(target.selector).forEach((selector: any) => {
      const type = selector?.type ?? selector?.['@type'];
      const value = selector?.value ?? selector?.['rdf:value'];
      if (typeof value !== 'string') return;
      if (type === 'SvgSelector' || type === 'oa:SvgSelector') svg ??= value;
      if (type === 'FragmentSelector' || type === 'oa:FragmentSelector') {
        fragments.push(value);
      }
    });
  }

  svg ??= anno.maeData?.target?.svg;
  if (svg) region.shapes = parseSvgShapes(svg);

  for (const fragment of fragments) {
    region.xywh ??= parseXywh(fragment);
    region.time ??= parseTime(fragment);
  }

  return region;
};

/** The canvas with this id in a IIIF Presentation 2 or 3 manifest. */
export const findCanvas = (manifest: any, canvasId: string): any => {
  const canvases = [
    ...asArray(manifest?.items),
    ...asArray(manifest?.sequences).flatMap((s: any) => asArray(s?.canvases)),
  ];
  return canvases.find((canvas: any) => {
    const id = idOf(canvas);
    return id !== undefined && withoutFragment(id) === canvasId;
  });
};

const imageServiceUrl = (resource: any): string | undefined => {
  const service = asArray(resource?.service).find((s: any) => idOf(s));
  const serviceId = idOf(service);
  if (!serviceId) return undefined;
  return `${serviceId.replace(/\/$/, '')}/full/!${PREVIEW_SIZE},${PREVIEW_SIZE}/0/default.jpg`;
};

const TIME_BASED_TYPES = [
  'Video',
  'Sound',
  'Audio',
  'dctypes:MovingImage',
  'dctypes:Sound',
];

/** Size of the canvas and an image of it, when it has one. */
export const getCanvasPreview = (canvas: any): CanvasPreview => {
  // Presentation 3: canvas.items[0].items[0].body; Presentation 2: canvas.images[0].resource.
  let body =
    asArray(asArray(asArray(canvas?.items)[0]?.items)[0]?.body)[0] ??
    asArray(canvas?.images)[0]?.resource;
  // A Choice: take its first option.
  if (body?.type === 'Choice' || body?.['@type'] === 'oa:Choice') {
    body = asArray(body.items ?? body.default)[0];
  }

  const type = body?.type ?? body?.['@type'];
  const isTimeBased =
    TIME_BASED_TYPES.includes(type) || canvas?.duration !== undefined;
  const thumbnail = asArray(canvas?.thumbnail)[0];

  let imageUrl: string | undefined;
  if (!isTimeBased) {
    imageUrl = imageServiceUrl(body) ?? idOf(body);
  }
  imageUrl ??= imageServiceUrl(thumbnail) ?? idOf(thumbnail);

  return {
    width: Number(canvas?.width) || undefined,
    height: Number(canvas?.height) || undefined,
    imageUrl,
    isTimeBased,
  };
};

/** Manifest URLs of a project, from its saved Mirador workspace. */
export const getProjectManifestIds = (project?: Project): string[] => {
  const workspace: any = project?.userWorkspace;
  if (!workspace) return [];
  const ids = [
    ...Object.keys(workspace.manifests ?? {}),
    ...asArray(workspace.catalog).map((entry: any) => entry?.manifestId),
    ...Object.values(workspace.windows ?? {}).map((w: any) => w?.manifestId),
  ];
  return [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
};

const manifestCache = new Map<string, Promise<any>>();

/** Manifest JSON: from the saved workspace if it holds it, else fetched once. */
const loadManifest = (project: Project | undefined, manifestId: string) => {
  const stored = (project?.userWorkspace as any)?.manifests?.[manifestId]?.json;
  if (stored) return Promise.resolve(stored);

  let pending = manifestCache.get(manifestId);
  if (!pending) {
    pending = fetch(manifestId)
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null);
    manifestCache.set(manifestId, pending);
  }
  return pending;
};

export const clearManifestCache = () => manifestCache.clear();

/** Look for the canvas in the project's manifests and describe its picture. */
export const resolveCanvasPreview = async (
  region: AnnotationRegion,
  project?: Project,
): Promise<CanvasPreview | null> => {
  if (!region.canvasId) return null;
  const manifestIds = getProjectManifestIds(project);
  if (region.manifestId) manifestIds.unshift(region.manifestId);

  for (const manifestId of new Set(manifestIds)) {
    const manifest = await loadManifest(project, manifestId);
    const canvas = manifest && findCanvas(manifest, region.canvasId);
    if (canvas) return getCanvasPreview(canvas);
  }
  return null;
};

/** 75 → "1:15", 3725 → "1:02:05". */
export const formatSeconds = (seconds: number): string => {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
