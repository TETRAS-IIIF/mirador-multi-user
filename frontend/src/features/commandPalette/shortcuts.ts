/**
 * The app-wide keyboard shortcuts, in one place: the search box shows them
 * next to its actions, and the shortcut help (item 2.3) can list them.
 * A key is written as on the keyboard; `Mod` is Ctrl, or ⌘ on a Mac.
 */
export interface AppShortcut {
  id: string;
  keys: string[];
  /** i18n key of what it does. */
  labelKey: string;
}

export const SHORTCUTS = {
  search: { id: 'search', keys: ['Mod', 'K'], labelKey: 'commandPalette.open' },
  assistant: {
    id: 'assistant',
    keys: ['Mod', '/'],
    labelKey: 'commandPalette.actions.openAssistant',
  },
} satisfies Record<string, AppShortcut>;

export const isMac = () =>
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** The keys as shown to the user: "Ctrl K", or "⌘ K" on a Mac. */
export const shortcutKeys = (keys: string[]): string[] =>
  keys.map((key) => (key === 'Mod' ? (isMac() ? '⌘' : 'Ctrl') : key));

export const formatShortcut = (keys: string[]): string =>
  shortcutKeys(keys).join(' ');

/** An element where typing happens: shortcuts must leave it alone. */
export const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

/** Ctrl+K (⌘K on a Mac): opens the search box. */
export const isSearchShortcut = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  !event.shiftKey &&
  event.key.toLowerCase() === 'k';
