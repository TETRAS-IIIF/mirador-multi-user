/**
 * Layout of the right side bar (an IDE-style secondary side bar): which
 * panels it shows and in which order, which ones are folded, whether they
 * are stacked or side by side, the share each one takes and how wide the
 * bar is. Pure functions: the store (sideBarStore.ts) keeps the state and
 * remembers it in the browser.
 */

export type PanelId = string;

export interface SideBarLayout {
  /** The bar is shown (otherwise only the strip on the right edge). */
  open: boolean;
  /** The panels shown, from top to bottom, or left to right. */
  slots: PanelId[];
  /** Panels folded to their header. */
  folded: PanelId[];
  /** Panels side by side instead of stacked. */
  sideBySide: boolean;
  /** Share of each panel, relative to the others' (1 when not set). */
  sizes: Record<PanelId, number>;
  /** Width of the bar, stacked and side by side (px). */
  width: number;
  sideWidth: number;
}

export const MIN_SPLIT = 0.15;
export const MAX_SPLIT = 0.85;
export const MIN_WIDTH = 300;
export const MAX_WIDTH = 1200;
export const DEFAULT_WIDTH = 380;
export const DEFAULT_SIDE_WIDTH = 760;

export const DEFAULT_LAYOUT: SideBarLayout = {
  open: false,
  slots: [],
  folded: [],
  sideBySide: false,
  sizes: {},
  width: DEFAULT_WIDTH,
  sideWidth: DEFAULT_SIDE_WIDTH,
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export const clampSplit = (split: number) => clamp(split, MIN_SPLIT, MAX_SPLIT);
export const clampWidth = (width: number) =>
  Math.round(clamp(width, MIN_WIDTH, MAX_WIDTH));

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Sizes read from storage; `split` is the former two-slot layout's divider. */
function readSizes(
  sizes: unknown,
  split: unknown,
  slots: PanelId[],
  available: readonly PanelId[],
): Record<PanelId, number> {
  if (sizes && typeof sizes === 'object') {
    return Object.fromEntries(
      Object.entries(sizes).filter(
        (entry): entry is [PanelId, number] =>
          available.includes(entry[0]) &&
          isFiniteNumber(entry[1]) &&
          entry[1] > 0,
      ),
    );
  }
  if (isFiniteNumber(split) && slots.length === 2) {
    const share = clampSplit(split);
    return { [slots[0]]: 2 * share, [slots[1]]: 2 * (1 - share) };
  }
  return {};
}

/**
 * A layout read from storage, made valid: unknown or unavailable panels
 * are dropped (e.g. the assistant on a build without it), and so are the
 * empty slots (null) of the former two-slot layout; a panel is there once
 * at most, numbers stay in range. The bar is closed when it holds no panel.
 */
export function normalizeLayout(
  value: unknown,
  available: readonly PanelId[],
): SideBarLayout {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<
    string,
    unknown
  >;
  const panelsIn = (list: unknown, allowed: readonly PanelId[]) => [
    ...new Set(
      (Array.isArray(list) ? list : []).filter(
        (id): id is PanelId => typeof id === 'string' && allowed.includes(id),
      ),
    ),
  ];
  const slots = panelsIn(raw.slots, available);
  return {
    open: raw.open === true && slots.length > 0,
    slots,
    folded: panelsIn(raw.folded, slots),
    sideBySide: raw.sideBySide === true,
    sizes: readSizes(raw.sizes, raw.split, slots, available),
    width: isFiniteNumber(raw.width) ? clampWidth(raw.width) : DEFAULT_WIDTH,
    sideWidth: isFiniteNumber(raw.sideWidth)
      ? clampWidth(raw.sideWidth)
      : DEFAULT_SIDE_WIDTH,
  };
}

/** Position of a panel in the bar; null when it is not there. */
export const slotOf = (layout: SideBarLayout, id: PanelId): number | null => {
  const index = layout.slots.indexOf(id);
  return index === -1 ? null : index;
};

/** The panel is on screen (bar open, panel in it), folded or not. */
export const isShown = (layout: SideBarLayout, id: PanelId) =>
  layout.open && slotOf(layout, id) !== null;

const unfold = (folded: PanelId[], id: PanelId) =>
  folded.filter((other) => other !== id);

/**
 * Shows a panel, unfolded. One already in the bar stays where it is;
 * otherwise it goes after the others.
 */
export function showPanel(layout: SideBarLayout, id: PanelId): SideBarLayout {
  return {
    ...layout,
    open: true,
    slots: layout.slots.includes(id) ? layout.slots : [...layout.slots, id],
    folded: unfold(layout.folded, id),
  };
}

/** Takes a panel out of the bar, which closes when none is left. */
export function hidePanel(layout: SideBarLayout, id: PanelId): SideBarLayout {
  if (slotOf(layout, id) === null) return layout;
  const slots = layout.slots.filter((other) => other !== id);
  return {
    ...layout,
    open: layout.open && slots.length > 0,
    slots,
    folded: unfold(layout.folded, id),
  };
}

/** The strip button of a panel: shows it, or hides it when it is shown. */
export function togglePanel(layout: SideBarLayout, id: PanelId): SideBarLayout {
  return isShown(layout, id) ? hidePanel(layout, id) : showPanel(layout, id);
}

export function toggleFold(layout: SideBarLayout, id: PanelId): SideBarLayout {
  if (slotOf(layout, id) === null) return layout;
  return {
    ...layout,
    folded: layout.folded.includes(id)
      ? unfold(layout.folded, id)
      : [...layout.folded, id],
  };
}

/**
 * Puts a panel at a position; the panels from there on make room for it. A
 * panel that was not shown is shown.
 */
export function movePanel(
  layout: SideBarLayout,
  id: PanelId,
  to: number,
): SideBarLayout {
  if (slotOf(layout, id) === to) return layout;
  const slots = layout.slots.filter((other) => other !== id);
  slots.splice(to, 0, id);
  return { ...layout, open: true, slots };
}

export const toggleSideBySide = (layout: SideBarLayout): SideBarLayout => ({
  ...layout,
  sideBySide: !layout.sideBySide,
});

const sizeOf = (layout: SideBarLayout, id: PanelId) => layout.sizes[id] ?? 1;

/** Share of the first of two panels in the room they take together. */
export const splitOf = (
  layout: SideBarLayout,
  first: PanelId,
  second: PanelId,
) => sizeOf(layout, first) / (sizeOf(layout, first) + sizeOf(layout, second));

/** Moves the limit between two panels; the others keep their size. */
export function setSplit(
  layout: SideBarLayout,
  first: PanelId,
  second: PanelId,
  split: number,
): SideBarLayout {
  const total = sizeOf(layout, first) + sizeOf(layout, second);
  const share = clampSplit(split);
  return {
    ...layout,
    sizes: {
      ...layout.sizes,
      [first]: total * share,
      [second]: total * (1 - share),
    },
  };
}

/** The panels that are not folded, in order: they share the bar's room. */
export const unfoldedPanels = (layout: SideBarLayout) =>
  layout.slots.filter((id) => !layout.folded.includes(id));

/**
 * Flex grow factor of an unfolded panel. They add up to the number of
 * unfolded panels: below 1, flex items would leave room unused.
 */
export function growOf(layout: SideBarLayout, id: PanelId) {
  const panels = unfoldedPanels(layout);
  const total = panels.reduce((sum, other) => sum + sizeOf(layout, other), 0);
  return (sizeOf(layout, id) / total) * panels.length;
}

const inColumns = (layout: SideBarLayout) =>
  layout.sideBySide && layout.slots.length > 1;

/** Width of the bar in its current arrangement. */
export const barWidth = (layout: SideBarLayout) =>
  inColumns(layout) ? layout.sideWidth : layout.width;

export const setBarWidth = (
  layout: SideBarLayout,
  width: number,
): SideBarLayout =>
  inColumns(layout)
    ? { ...layout, sideWidth: clampWidth(width) }
    : { ...layout, width: clampWidth(width) };
