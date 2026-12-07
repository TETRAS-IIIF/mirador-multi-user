/* eslint-disable @typescript-eslint/no-explicit-any -- Mirador's Redux state and OSD viewer are untyped. */
import {
  addCompanionWindow,
  addResource,
  addWindow,
  hoverAnnotation,
  OSDReferences,
  receiveAnnotation,
  selectAnnotation,
  setCanvas,
} from 'mirador';
import MMUAdapter from '../mirador/adapter/MMUAdapter';
import type { Region } from './api.ts';

/**
 * Glue between the assistant and the Mirador viewer: reads what the user is
 * looking at, and runs the viewer actions Claude asks for.
 */
type Viewer = {
  store: { getState: () => any; dispatch: (action: unknown) => void };
};

/** The window to act on: the focused one, else the first one. */
export function activeWindow(viewer: Viewer | undefined) {
  const state = viewer?.store?.getState();
  if (!state) return null;
  const ids: string[] =
    state.workspace?.windowIds ?? Object.keys(state.windows ?? {});
  const id = state.workspace?.focusedWindowId ?? ids[0];
  const window = id ? state.windows?.[id] : null;
  return window
    ? { id, manifestId: window.manifestId, canvasId: window.canvasId }
    : null;
}

/** Context sent with each message: open manifest and canvas. */
export function viewerContext(viewer: Viewer | undefined) {
  const window = activeWindow(viewer);
  return window
    ? { manifestId: window.manifestId, canvasId: window.canvasId }
    : {};
}

/** Reloads a canvas's annotation page (e.g. after a draft was written). */
export async function refreshCanvas(
  viewer: Viewer | undefined,
  projectId: number,
  canvasId: string,
  showDrafts: () => boolean,
) {
  if (!viewer) return;
  const adapter = new MMUAdapter(projectId, `${canvasId}/annotationPage`, '', {
    showDrafts,
  });
  const page = await adapter.all();
  viewer.store.dispatch(
    receiveAnnotation(canvasId, adapter.annotationPageId, page),
  );
}

/** Opens the annotation list of the active window (the review list). */
export function openAnnotationList(viewer: Viewer | undefined) {
  const window = activeWindow(viewer);
  if (!viewer || !window) return;
  viewer.store.dispatch(
    addCompanionWindow(window.id, {
      content: 'annotations',
      position: 'right',
    }),
  );
}

/** Runs a viewer action and returns a short text result for Claude. */
export function runViewerAction(
  viewer: Viewer | undefined,
  action: string,
  args: Record<string, any>,
): string {
  const window = activeWindow(viewer);
  if (!viewer || !window) return 'No viewer window is open.';
  switch (action) {
    case 'open_canvas':
      viewer.store.dispatch(setCanvas(window.id, String(args.canvas_id)));
      return `Opened ${args.canvas_id}.`;
    case 'zoom_to': {
      if (window.canvasId !== args.canvas_id) {
        viewer.store.dispatch(setCanvas(window.id, String(args.canvas_id)));
      }
      const region = args.region as Region | undefined;
      const osd = OSDReferences?.get(window.id)?.current as any;
      if (!region || !osd?.viewport)
        return 'Opened the canvas; zoom is not available.';
      zoomTo(osd, region, 0);
      return 'Zoomed on the region.';
    }
    case 'highlight':
      viewer.store.dispatch(
        hoverAnnotation(window.id, (args.annotation_ids as string[]) ?? []),
      );
      return 'Highlighted.';
    default:
      return `Unknown viewer action ${action}.`;
  }
}

/** What the browser answers to `add_manifest` (mmu-agents-backend). */
export type AddManifestResult =
  | { ok: true; opened: boolean; alreadyPresent?: boolean }
  | { ok: false; error: string };

/**
 * Adds a manifest the user approved to the open project: to Mirador's
 * catalog, the way Mirador's "Add resources" does, and, with `open`, in a new
 * window. The project's autosave then writes the workspace to MMU.
 */
export function addManifestToProject(
  viewer: Viewer | undefined,
  openProjectId: number | undefined,
  args: Record<string, any>,
): AddManifestResult {
  if (openProjectId === undefined)
    return { ok: false, error: 'No project is open.' };
  if (args.project_id !== openProjectId)
    return {
      ok: false,
      error: 'The user has left the project: another project is open.',
    };
  const state = viewer?.store?.getState();
  if (!viewer || !state)
    return { ok: false, error: 'The viewer is not ready.' };
  const manifestId = args.manifest_id;
  if (typeof manifestId !== 'string' || !/^https?:\/\//i.test(manifestId))
    return { ok: false, error: 'The manifest has no valid URL.' };
  try {
    const catalog: { manifestId?: string }[] = Array.isArray(state.catalog)
      ? state.catalog
      : [];
    const alreadyPresent = catalog.some((e) => e?.manifestId === manifestId);
    if (!alreadyPresent) viewer.store.dispatch(addResource(manifestId));
    const open = args.open === true;
    if (open) viewer.store.dispatch(addWindow({ manifestId }));
    return {
      ok: true,
      opened: open,
      ...(alreadyPresent ? { alreadyPresent } : {}),
    };
  } catch (error) {
    return { ok: false, error: `The viewer refused it: ${error}` };
  }
}

/**
 * Fits `region` (canvas pixels) in the viewer, with `margin` (fraction of the
 * region) around it. Mirador lays canvases out in canvas pixels, so canvas
 * coordinates are viewport coordinates for the canvas shown first.
 */
function zoomTo(
  osd: any,
  region: Region,
  margin = 0.25,
  coveredUntilX?: number,
) {
  const viewport = osd.viewport;
  // OpenSeadragon's Rect (Mirador doesn't export it, and its instances report
  // Object as their constructor): made from the prototype of a Rect it created.
  const bounds = viewport.getBounds();
  const mx = region.w * margin;
  const my = region.h * margin;
  let x = region.x - mx;
  let width = region.w + 2 * mx;
  // A panel covers the left of the viewer: the region goes to the right of it.
  const box = osd.element?.getBoundingClientRect?.();
  if (coveredUntilX !== undefined && box?.width > 0) {
    const covered = Math.min(
      0.7,
      Math.max(0, (coveredUntilX - box.left) / box.width),
    );
    const wider = width / (1 - covered);
    x -= wider - width;
    width = wider;
  }
  const rect = Object.assign(Object.create(Object.getPrototypeOf(bounds)), {
    x,
    y: region.y - my,
    width,
    height: region.h + 2 * my,
    degrees: 0,
  });
  viewport.fitBounds(rect);
}

/** Bounding box of the numbers in an SVG selector's shapes (x y pairs). */
function svgBounds(svg: string): Region | null {
  const values: number[] = [];
  for (const match of svg.matchAll(/\b(?:d|points)="([^"]*)"/g)) {
    values.push(...(match[1].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number));
  }
  const xs = values.filter((_, i) => i % 2 === 0);
  const ys = values.filter((_, i) => i % 2 === 1);
  if (!xs.length || !ys.length) return null;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

const xywh = (value: string): Region | null => {
  const m = value.match(
    /xywh=(?:pixel:)?(-?[\d.]+),(-?[\d.]+),([\d.]+),([\d.]+)/,
  );
  return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null;
};

/**
 * Canvas and bounding box of a W3C annotation target: "canvas#xywh=…",
 * { source, selector: FragmentSelector | SvgSelector | [..] }. The region is
 * null when the target is the whole canvas.
 */
export function targetRegion(
  target: any,
): { canvasId: string; region: Region | null } | null {
  const first = Array.isArray(target) ? target[0] : target;
  if (!first) return null;
  if (typeof first === 'string') {
    const [canvasId, fragment = ''] = first.split('#');
    return { canvasId, region: xywh(fragment) };
  }
  const source = first.source?.id ?? first.source;
  if (typeof source !== 'string') return null;
  const selectors = Array.isArray(first.selector)
    ? first.selector
    : [first.selector].filter(Boolean);
  for (const selector of selectors) {
    if (selector?.type === 'FragmentSelector') {
      const region = xywh(String(selector.value ?? ''));
      if (region) return { canvasId: source, region };
    }
  }
  for (const selector of selectors) {
    if (selector?.type === 'SvgSelector') {
      const region = svgBounds(String(selector.value ?? ''));
      if (region) return { canvasId: source, region };
    }
  }
  return { canvasId: source, region: null };
}

/**
 * Shows an annotation in the active window: opens its canvas if needed,
 * zooms on its region (with a margin) and selects it, so it is highlighted.
 */
export function showAnnotation(
  viewer: Viewer | undefined,
  annotation: { id: string; canvasId: string; target: unknown },
  {
    coveredUntilX,
  }: {
    /** Screen x up to which a panel covers the viewer (the review queue). */
    coveredUntilX?: number;
  } = {},
) {
  const window = activeWindow(viewer);
  if (!viewer || !window) return;
  const located = targetRegion(annotation.target);
  const canvasId = located?.canvasId ?? annotation.canvasId;
  const osd = OSDReferences?.get(window.id)?.current as any;
  const zoom = () => {
    if (located?.region && osd?.viewport)
      zoomTo(osd, located.region, 0.25, coveredUntilX);
    viewer.store.dispatch(selectAnnotation(window.id, annotation.id));
  };
  if (window.canvasId !== canvasId) {
    viewer.store.dispatch(setCanvas(window.id, canvasId));
    // Zoom once the new canvas is open.
    if (osd?.addOnceHandler) osd.addOnceHandler('open', zoom);
    else setTimeout(zoom, 500);
    return;
  }
  zoom();
}

/**
 * Same as showAnnotation, for a viewer that is still starting: waits for
 * the window's image viewer, then zooms on the annotation and selects it.
 */
export function showAnnotationWhenReady(
  viewer: Viewer | undefined,
  annotation: { id: string; canvasId: string; target: unknown },
  { tries = 25, delayMs = 200 } = {},
) {
  let left = tries;
  const attempt = () => {
    const window = activeWindow(viewer);
    const osd = window ? (OSDReferences?.get(window.id)?.current as any) : null;
    if ((window && osd?.viewport) || left <= 0) {
      showAnnotation(viewer, annotation);
      return;
    }
    left -= 1;
    setTimeout(attempt, delayMs);
  };
  attempt();
}

/** Rectangle between two points, in whole canvas pixels, clamped at 0. */
export function regionFromPoints(
  a: { x: number; y: number },
  b: { x: number; y: number },
): Region {
  const x = Math.max(0, Math.round(Math.min(a.x, b.x)));
  const y = Math.max(0, Math.round(Math.min(a.y, b.y)));
  return {
    x,
    y,
    w: Math.max(1, Math.round(Math.max(a.x, b.x)) - x),
    h: Math.max(1, Math.round(Math.max(a.y, b.y)) - y),
  };
}

const REGION_OVERLAY_ID = 'mmu-assistant-region';

/** The region outline drawn on each window's viewer, kept in sync with zoom and pan. */
const outlines = new Map<
  string,
  { osd: any; element: HTMLElement; follow: () => void }
>();

/** Draws (or moves) the outline of `region`, in canvas coordinates, on `osd`. */
function drawOutline(windowId: string, osd: any, region: Region) {
  let outline = outlines.get(windowId);
  if (!outline || outline.osd !== osd) {
    removeOutline(windowId);
    const element = document.createElement('div');
    element.id = REGION_OVERLAY_ID;
    Object.assign(element.style, {
      background: 'rgba(25, 118, 210, 0.08)',
      border: '2px dashed #1976d2',
      boxSizing: 'border-box',
      pointerEvents: 'none',
      position: 'absolute',
      zIndex: '10',
    });
    osd.element?.appendChild(element);
    const follow = () => place(osd, element);
    osd.addHandler('update-viewport', follow);
    outline = { osd, element, follow };
    outlines.set(windowId, outline);
  }
  outline.element.dataset.region = JSON.stringify(region);
  place(osd, outline.element);
}

/** Positions the outline from its canvas region (viewport = canvas coordinates). */
function place(osd: any, element: HTMLElement) {
  const region = JSON.parse(element.dataset.region ?? 'null') as Region | null;
  if (!region) return;
  // An OpenSeadragon Point (Mirador doesn't export the class, and its instances report
  // Object as their constructor): made from the prototype of a point OpenSeadragon created.
  const pointProto = Object.getPrototypeOf(osd.viewport.getCenter());
  const Point = (x: number, y: number) =>
    Object.assign(Object.create(pointProto), { x, y });
  const a = osd.viewport.pixelFromPoint(Point(region.x, region.y), true);
  const b = osd.viewport.pixelFromPoint(
    Point(region.x + region.w, region.y + region.h),
    true,
  );
  Object.assign(element.style, {
    height: `${Math.max(1, b.y - a.y)}px`,
    left: `${a.x}px`,
    top: `${a.y}px`,
    width: `${Math.max(1, b.x - a.x)}px`,
  });
}

function removeOutline(windowId: string) {
  const outline = outlines.get(windowId);
  if (!outline) return;
  outline.osd.removeHandler('update-viewport', outline.follow);
  outline.element.remove();
  outlines.delete(windowId);
}

/**
 * Removes every selected-region outline, whatever window it was drawn on: the
 * focused window may have changed since the region was selected.
 */
export function clearRegionOverlay() {
  [...outlines.keys()].forEach(removeOutline);
}

/**
 * Lets the user drag a rectangle on the image of the active window. Calls
 * `onSelect` with the region in canvas coordinates, or `onCancel` (Escape,
 * or no image). Returns a function that stops the selection.
 */
export function selectRegion(
  viewer: Viewer | undefined,
  onSelect: (selection: { canvasId: string; region: Region }) => void,
  onCancel: () => void,
): () => void {
  const window = activeWindow(viewer);
  const osd = window && (OSDReferences?.get(window.id)?.current as any);
  if (!window?.canvasId || !osd?.viewport) {
    onCancel();
    return () => undefined;
  }
  removeOutline(window.id);
  let start: { x: number; y: number } | null = null;
  const toCanvas = (position: unknown) =>
    osd.viewport.pointFromPixel(position) as { x: number; y: number };

  const onPress = (event: any) => {
    event.preventDefaultAction = true;
    start = toCanvas(event.position);
    drawOutline(window.id, osd, regionFromPoints(start, start));
  };
  const onDrag = (event: any) => {
    // Select instead of panning.
    event.preventDefaultAction = true;
    if (!start) return;
    drawOutline(
      window.id,
      osd,
      regionFromPoints(start, toCanvas(event.position)),
    );
  };
  const onRelease = (event: any) => {
    event.preventDefaultAction = true;
    if (!start) return;
    const region = regionFromPoints(start, toCanvas(event.position));
    drawOutline(window.id, osd, region);
    stop(false);
    onSelect({ canvasId: window.canvasId, region });
  };
  const onClick = (event: any) => {
    event.preventDefaultAction = true;
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      stop(true);
      onCancel();
    }
  };
  const stop = (clear: boolean) => {
    osd.removeHandler('canvas-press', onPress);
    osd.removeHandler('canvas-drag', onDrag);
    osd.removeHandler('canvas-release', onRelease);
    osd.removeHandler('canvas-click', onClick);
    document.removeEventListener('keydown', onKey);
    if (osd.element) osd.element.style.cursor = '';
    if (clear) removeOutline(window.id);
  };

  osd.addHandler('canvas-press', onPress);
  osd.addHandler('canvas-drag', onDrag);
  osd.addHandler('canvas-release', onRelease);
  osd.addHandler('canvas-click', onClick);
  document.addEventListener('keydown', onKey);
  if (osd.element) osd.element.style.cursor = 'crosshair';
  return () => stop(true);
}
