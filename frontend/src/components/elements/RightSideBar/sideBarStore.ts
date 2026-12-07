import { useSyncExternalStore } from 'react';
import {
  DEFAULT_LAYOUT,
  hidePanel,
  isShown,
  normalizeLayout,
  type PanelId,
  showPanel,
  type SideBarLayout,
  togglePanel,
} from './sideBarLayout.ts';

/**
 * The right side bar's layout, shared by the bar and by whoever opens one
 * of its panels (Ctrl + /, "Create with the assistant", the media and
 * manifest tiles' "mention to the assistant"). Remembered in the browser.
 */
export const LAYOUT_KEY = 'mmu.sideBar.layout';
/** Before the side bar: whether the assistant dock was open. */
const OLD_DOCK_KEY = 'mmu.assistant.dockOpen';
/** Panels that were renamed: the single Library became Media + Manifests. */
const RENAMED_PANELS: Record<string, PanelId> = { library: 'media' };

/** A stored layout with its old panel ids replaced by the current ones. */
export function renameOldPanels(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const raw = value as Record<string, unknown>;
  const rename = (id: unknown) =>
    typeof id === 'string' && id in RENAMED_PANELS ? RENAMED_PANELS[id] : id;
  return {
    ...raw,
    ...(Array.isArray(raw.slots) ? { slots: raw.slots.map(rename) } : {}),
    ...(Array.isArray(raw.folded) ? { folded: raw.folded.map(rename) } : {}),
  };
}

let layout: SideBarLayout = DEFAULT_LAYOUT;
let available: readonly PanelId[] = [];
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

function readStored(): unknown {
  try {
    const stored = window.localStorage.getItem(LAYOUT_KEY);
    if (stored) return renameOldPanels(JSON.parse(stored));
    // The assistant dock was open: the bar opens on the assistant.
    if (window.localStorage.getItem(OLD_DOCK_KEY) === 'true')
      return { open: true, slots: ['assistant', null] };
  } catch {
    // Blocked storage or a broken value: the default layout.
  }
  return null;
}

function store(value: SideBarLayout) {
  try {
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(value));
  } catch {
    // Private mode or blocked storage: the bar works, unremembered.
  }
}

/**
 * Called by the bar with the panels it has: reads the remembered layout,
 * keeping only those panels.
 */
export function initSideBar(panels: readonly PanelId[]) {
  available = panels;
  layout = normalizeLayout(readStored(), panels);
  notify();
}

export const getSideBarLayout = () => layout;

export function updateSideBar(
  change: (layout: SideBarLayout) => SideBarLayout,
) {
  const next = change(layout);
  if (next === layout) return;
  layout = normalizeLayout(
    next,
    available.length
      ? available
      : next.slots.filter((id): id is PanelId => id !== null),
  );
  store(layout);
  notify();
}

export const showSidePanel = (id: PanelId) =>
  updateSideBar((current) => showPanel(current, id));
export const hideSidePanel = (id: PanelId) =>
  updateSideBar((current) => hidePanel(current, id));
export const toggleSidePanel = (id: PanelId) =>
  updateSideBar((current) => togglePanel(current, id));
export const isSidePanelShown = (id: PanelId) => isShown(layout, id);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSideBarLayout() {
  return useSyncExternalStore(subscribe, getSideBarLayout);
}

/** Tests: back to a closed bar with no panel. */
export function resetSideBar() {
  layout = DEFAULT_LAYOUT;
  available = [];
  notify();
}
