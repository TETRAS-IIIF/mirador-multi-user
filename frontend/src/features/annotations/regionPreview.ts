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
  /** IIIF Image service of the canvas image, to request a crop. */
  serviceId?: string;
  /** The image file itself, when there is no service. */
  fileUrl?: string;
  /** Image size in pixels, when it differs from the canvas size. */
  imageWidth?: number;
  imageHeight?: number;
}

/** A rectangle in canvas coordinates. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** An image placed in canvas coordinates, for the zoomed view. */
export interface DetailImage extends Box {
  href: string;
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

const serviceIdOf = (resource: any): string | undefined => {
  const service = asArray(resource?.service).find((s: any) => idOf(s));
  return idOf(service)?.replace(/\/$/, '');
};

const imageServiceUrl = (resource: any): string | undefined => {
  const serviceId = serviceIdOf(resource);
  if (!serviceId) return undefined;
  return `${serviceId}/full/!${PREVIEW_SIZE},${PREVIEW_SIZE}/0/default.jpg`;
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
  let serviceId: string | undefined;
  let fileUrl: string | undefined;
  if (!isTimeBased) {
    serviceId = serviceIdOf(body);
    fileUrl = serviceId ? undefined : idOf(body);
    imageUrl = imageServiceUrl(body) ?? fileUrl;
  }
  imageUrl ??= imageServiceUrl(thumbnail) ?? idOf(thumbnail);

  return {
    width: Number(canvas?.width) || undefined,
    height: Number(canvas?.height) || undefined,
    imageUrl,
    isTimeBased,
    serviceId,
    fileUrl,
    imageWidth: Number(body?.width) || undefined,
    imageHeight: Number(body?.height) || undefined,
  };
};

// Number of parameters taken by each SVG path command.
const PATH_PARAMS: Record<string, number> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
};

/** Points of an SVG path (end and control points), in absolute coordinates. */
const pathPoints = (d: string): [number, number][] => {
  const tokens =
    d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const points: [number, number][] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let command = '';
  let i = 0;

  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++];
    const lower = command.toLowerCase();
    const count = PATH_PARAMS[lower];
    if (count === undefined) return points;
    if (count === 0) {
      x = startX;
      y = startY;
      // Numbers right after Z are invalid: the next loop stops on them.
      command = '';
      continue;
    }
    const args = tokens.slice(i, i + count).map(Number);
    if (args.length < count || args.some((n) => !Number.isFinite(n))) break;
    i += count;
    const relative = command !== command.toUpperCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;

    if (lower === 'h') {
      x = ox + args[0];
    } else if (lower === 'v') {
      y = oy + args[0];
    } else if (lower === 'a') {
      x = ox + args[5];
      y = oy + args[6];
    } else {
      for (let k = 0; k < count - 2; k += 2) {
        points.push([ox + args[k], oy + args[k + 1]]);
      }
      x = ox + args[count - 2];
      y = oy + args[count - 1];
    }
    points.push([x, y]);
    if (lower === 'm') {
      startX = x;
      startY = y;
      // Extra pairs after a moveto are linetos.
      command = relative ? 'l' : 'L';
    }
  }
  return points;
};

const shapePoints = ({ tag, attrs }: RegionShape): [number, number][] => {
  const n = (name: string) => Number.parseFloat(attrs[name]) || 0;
  switch (tag) {
    case 'path':
      return pathPoints(attrs.d ?? '');
    case 'rect':
      return [
        [n('x'), n('y')],
        [n('x') + n('width'), n('y') + n('height')],
      ];
    case 'circle':
      return [
        [n('cx') - n('r'), n('cy') - n('r')],
        [n('cx') + n('r'), n('cy') + n('r')],
      ];
    case 'ellipse':
      return [
        [n('cx') - n('rx'), n('cy') - n('ry')],
        [n('cx') + n('rx'), n('cy') + n('ry')],
      ];
    case 'line':
      return [
        [n('x1'), n('y1')],
        [n('x2'), n('y2')],
      ];
    default: {
      const values = (attrs.points ?? '')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      const pairs: [number, number][] = [];
      for (let k = 0; k + 1 < values.length; k += 2)
        pairs.push([values[k], values[k + 1]]);
      return pairs;
    }
  }
};

/**
 * Box around the annotated region in canvas coordinates, with some margin,
 * kept inside the canvas. Undefined when the annotation targets no region.
 */
export const getRegionBounds = (
  region: AnnotationRegion,
  width: number,
  height: number,
): Box | undefined => {
  let box: Box | undefined;
  if (region.shapes.length > 0) {
    const points = region.shapes
      .flatMap(shapePoints)
      .filter(([px, py]) => Number.isFinite(px) && Number.isFinite(py));
    if (points.length > 0) {
      const xs = points.map(([px]) => px);
      const ys = points.map(([, py]) => py);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      box = { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
  }
  if (!box && region.xywh) {
    const { x, y, w, h, percent } = region.xywh;
    const sx = percent ? width / 100 : 1;
    const sy = percent ? height / 100 : 1;
    box = { x: x * sx, y: y * sy, w: w * sx, h: h * sy };
  }
  if (!box) return undefined;

  // 10% margin, at least 1% of the canvas, so the region keeps some context.
  const margin = Math.max(
    Math.max(box.w, box.h) * 0.1,
    Math.max(width, height) * 0.01,
  );
  const x0 = Math.max(0, box.x - margin);
  const y0 = Math.max(0, box.y - margin);
  const x1 = Math.min(width, box.x + box.w + margin);
  const y1 = Math.min(height, box.y + box.h + margin);
  if (x1 <= x0 || y1 <= y0) return undefined;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/**
 * Image for the zoomed view, placed in canvas coordinates: a crop asked to the
 * IIIF image service, else the whole image file (the browser crops it).
 */
export const getDetailImage = (
  preview: CanvasPreview,
  bounds: Box,
): DetailImage | undefined => {
  const { width, height } = preview;
  if (!width || !height) return undefined;

  if (preview.serviceId) {
    const sx = (preview.imageWidth ?? width) / width;
    const sy = (preview.imageHeight ?? height) / height;
    const region = [
      Math.round(bounds.x * sx),
      Math.round(bounds.y * sy),
      Math.max(1, Math.round(bounds.w * sx)),
      Math.max(1, Math.round(bounds.h * sy)),
    ].join(',');
    return {
      href: `${preview.serviceId}/${region}/!${PREVIEW_SIZE},${PREVIEW_SIZE}/0/default.jpg`,
      ...bounds,
    };
  }
  if (preview.fileUrl) {
    return { href: preview.fileUrl, x: 0, y: 0, w: width, h: height };
  }
  return undefined;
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
/** The canvas in the project's manifests, with the manifest holding it. */
export const findCanvasInProject = async (
  canvasId: string,
  project?: Project,
  manifestId?: string,
): Promise<{ manifest: any; canvas: any } | null> => {
  const manifestIds = getProjectManifestIds(project);
  if (manifestId) manifestIds.unshift(manifestId);
  for (const id of new Set(manifestIds)) {
    const manifest = await loadManifest(project, id);
    const canvas = manifest && findCanvas(manifest, canvasId);
    if (canvas) return { manifest, canvas };
  }
  return null;
};

/** Look for the canvas in the project's manifests and describe its picture. */
export const resolveCanvasPreview = async (
  region: AnnotationRegion,
  project?: Project,
): Promise<CanvasPreview | null> => {
  if (!region.canvasId) return null;
  const found = await findCanvasInProject(
    region.canvasId,
    project,
    region.manifestId,
  );
  return found ? getCanvasPreview(found.canvas) : null;
};

/** Text of a IIIF label (Presentation 2 or 3), '' when none. */
export const labelText = (label: any): string => {
  if (!label) return '';
  if (typeof label === 'string') return label;
  if (Array.isArray(label)) {
    return label
      .map((l) => (typeof l === 'string' ? l : (l?.['@value'] ?? '')))
      .filter(Boolean)
      .join(' ');
  }
  if (typeof label === 'object') {
    if (typeof label['@value'] === 'string') return label['@value'];
    const values = label.none ?? label.en ?? Object.values(label)[0];
    return Array.isArray(values) ? values.join(' ') : String(values ?? '');
  }
  return '';
};

export interface CanvasNames {
  canvas?: string;
  manifest?: string;
}

/** Labels of a canvas and of its manifest, from the project's manifests. */
export const resolveCanvasNames = async (
  canvasId: string,
  project?: Project,
): Promise<CanvasNames> => {
  const found = await findCanvasInProject(canvasId, project);
  if (!found) return {};
  return {
    canvas: labelText(found.canvas.label) || undefined,
    manifest: labelText(found.manifest.label) || undefined,
  };
};

/** Short name of a canvas without a label: the end of its id. */
export const canvasFallbackName = (canvasId: string): string =>
  canvasId.split('/').filter(Boolean).pop() ?? canvasId;

/** 75 → "1:15", 3725 → "1:02:05". */
export const formatSeconds = (seconds: number): string => {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
