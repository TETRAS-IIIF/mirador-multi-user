import { useSyncExternalStore } from 'react';

/**
 * The shortcut help (item 2.3) registers how to open it here; the search
 * box then offers "Keyboard shortcuts". Nothing registered: no such action.
 */
let openHelp: (() => void) | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function registerShortcutHelp(open: () => void) {
  openHelp = open;
  notify();
  return () => {
    if (openHelp === open) {
      openHelp = null;
      notify();
    }
  };
}

export function openShortcutHelp() {
  openHelp?.();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether a shortcut help is there to open. */
export const useShortcutHelpAvailable = () =>
  useSyncExternalStore(subscribe, () => openHelp !== null);
