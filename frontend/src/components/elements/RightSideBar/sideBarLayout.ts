/**
 * Layout of the right side bar (an IDE-style secondary side bar): which
 * panel sits in each of its two slots, which ones are folded, whether the
 * slots are stacked or side by side, where the divider is and how wide the
 * bar is. Pure functions: the store (sideBarStore.ts) keeps the state and
 * remembers it in the browser.
 */

export type PanelId = string;
export type SlotIndex = 0 | 1;

export interface SideBarLayout {
  /** The bar is shown (otherwise only the strip on the right edge). */
  open: boolean;
  /** The panel in each slot: top and bottom, or left and right. */
  slots: [PanelId | null, PanelId | null];
  /** Panels folded to their header. */
  folded: PanelId[];
  /** Slots side by side instead of stacked. */
  sideBySide: boolean;
  /** Share of the first slot when both are unfolded (0.15 to 0.85). */
  split: number;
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
  slots: [null, null],
  folded: [],
  sideBySide: false,
  split: 0.5,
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

/**
 * A layout read from storage, made valid: unknown or unavailable panels
 * are dropped (e.g. the assistant on a build without it), a panel is in one
 * slot at most, numbers stay in range. The bar is closed when it holds no
 * panel.
 */
export function normalizeLayout(
  value: unknown,
  available: readonly PanelId[],
): SideBarLayout {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<
    Record<keyof SideBarLayout, unknown>
  >;
  const slotsIn = Array.isArray(raw.slots) ? raw.slots : [];
  const first =
    typeof slotsIn[0] === 'string' && available.includes(slotsIn[0])
      ? slotsIn[0]
      : null;
  const secondRaw =
    typeof slotsIn[1] === 'string' && available.includes(slotsIn[1])
      ? slotsIn[1]
      : null;
  const second = secondRaw === first ? null : secondRaw;
  const slots: [PanelId | null, PanelId | null] = [first, second];
  const folded = Array.isArray(raw.folded)
    ? raw.folded.filter(
        (id): id is PanelId =>
          typeof id === 'string' && slots.includes(id as PanelId),
      )
    : [];
  return {
    open: raw.open === true && (first !== null || second !== null),
    slots,
    folded: [...new Set(folded)],
    sideBySide: raw.sideBySide === true,
    split: isFiniteNumber(raw.split) ? clampSplit(raw.split) : 0.5,
    width: isFiniteNumber(raw.width) ? clampWidth(raw.width) : DEFAULT_WIDTH,
    sideWidth: isFiniteNumber(raw.sideWidth)
      ? clampWidth(raw.sideWidth)
      : DEFAULT_SIDE_WIDTH,
  };
}

export const slotOf = (layout: SideBarLayout, id: PanelId): SlotIndex | null =>
  layout.slots[0] === id ? 0 : layout.slots[1] === id ? 1 : null;

/** The panel is on screen (bar open, panel in a slot), folded or not. */
export const isShown = (layout: SideBarLayout, id: PanelId) =>
  layout.open && slotOf(layout, id) !== null;

const unfold = (folded: PanelId[], id: PanelId) =>
  folded.filter((other) => other !== id);

/**
 * Shows a panel, unfolded. One already in a slot stays there; otherwise it
 * takes the first empty slot, or replaces the panel of the second one.
 */
export function showPanel(layout: SideBarLayout, id: PanelId): SideBarLayout {
  const folded = unfold(layout.folded, id);
  if (slotOf(layout, id) !== null) return { ...layout, open: true, folded };
  const slots: [PanelId | null, PanelId | null] = [...layout.slots];
  if (slots[0] === null) slots[0] = id;
  else slots[1] = id;
  return {
    ...layout,
    open: true,
    slots,
    folded: folded.filter((other) => slots.includes(other)),
  };
}

/** Takes a panel out of its slot; the bar closes when none is left. */
export function hidePanel(layout: SideBarLayout, id: PanelId): SideBarLayout {
  const slot = slotOf(layout, id);
  if (slot === null) return layout;
  const slots: [PanelId | null, PanelId | null] = [...layout.slots];
  slots[slot] = null;
  // The remaining panel moves up (or left) to the first slot.
  const packed: [PanelId | null, PanelId | null] =
    slots[0] === null ? [slots[1], null] : slots;
  return {
    ...layout,
    open: layout.open && packed[0] !== null,
    slots: packed,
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
 * Puts a panel in a slot. The panel already there takes the other slot
 * (the two swap); a panel that was not shown is shown.
 */
export function movePanel(
  layout: SideBarLayout,
  id: PanelId,
  to: SlotIndex,
): SideBarLayout {
  const from = slotOf(layout, id);
  if (from === to) return layout;
  const slots: [PanelId | null, PanelId | null] = [...layout.slots];
  const displaced = slots[to];
  slots[to] = id;
  if (from !== null) slots[from] = displaced;
  return {
    ...layout,
    open: true,
    slots,
    folded: layout.folded.filter((other) => slots.includes(other)),
  };
}

export const swapSlots = (layout: SideBarLayout): SideBarLayout => ({
  ...layout,
  slots: [layout.slots[1], layout.slots[0]],
});

export const toggleSideBySide = (layout: SideBarLayout): SideBarLayout => ({
  ...layout,
  sideBySide: !layout.sideBySide,
});

export const setSplit = (
  layout: SideBarLayout,
  split: number,
): SideBarLayout => ({ ...layout, split: clampSplit(split) });

/** Width of the bar in its current arrangement. */
export const barWidth = (layout: SideBarLayout) =>
  layout.sideBySide && layout.slots[0] !== null && layout.slots[1] !== null
    ? layout.sideWidth
    : layout.width;

export const setBarWidth = (
  layout: SideBarLayout,
  width: number,
): SideBarLayout =>
  layout.sideBySide && layout.slots[0] !== null && layout.slots[1] !== null
    ? { ...layout, sideWidth: clampWidth(width) }
    : { ...layout, width: clampWidth(width) };
