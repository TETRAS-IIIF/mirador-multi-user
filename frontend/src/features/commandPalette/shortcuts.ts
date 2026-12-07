/**
 * The keyboard shortcuts, in one place: the search box shows them next to
 * its actions, and the shortcut sheet ("?") lists them by context.
 * A key is written as on the keyboard; `Mod` is Ctrl, or ⌘ on a Mac.
 */
export interface AppShortcut {
  id: string;
  /** Where the shortcut works (a section of the shortcut sheet). */
  context: ShortcutContext;
  keys: string[];
  /** Another combination doing the same, e.g. ↓ for J. */
  altKeys?: string[];
  /** i18n key of what it does. */
  labelKey: string;
}

/** The sections of the shortcut sheet, in the order shown. */
export const SHORTCUT_CONTEXTS = [
  'everywhere',
  'review',
  'editor',
  'json',
] as const;
export type ShortcutContext = (typeof SHORTCUT_CONTEXTS)[number];

const review = (id: string, keys: string[], altKeys?: string[]) => ({
  id: `review-${id}`,
  context: 'review' as const,
  keys,
  altKeys,
  labelKey: `shortcutHelp.review.${id}`,
});
const editor = (id: string, keys: string[], altKeys?: string[]) => ({
  id: `editor-${id}`,
  context: 'editor' as const,
  keys,
  altKeys,
  labelKey: `shortcutHelp.editor.${id}`,
});

export const SHORTCUTS = {
  search: {
    id: 'search',
    context: 'everywhere',
    keys: ['Mod', 'K'],
    labelKey: 'commandPalette.open',
  },
  help: {
    id: 'help',
    context: 'everywhere',
    keys: ['?'],
    labelKey: 'shortcutHelp.title',
  },
  assistant: {
    id: 'assistant',
    context: 'everywhere',
    keys: ['Mod', '/'],
    labelKey: 'commandPalette.actions.openAssistant',
  },
  // The keys of every review list: review queue and annotations page
  // (features/annotations/hooks/useReviewKeyboard.ts, `reviewAction`). That
  // hook doesn't export a key list: keep both, and `shortcutHelp.reviewHint`,
  // in step. Same order as the buttons: Accept, Edit, Reject.
  reviewNext: review('next', ['J'], ['↓']),
  reviewPrevious: review('previous', ['K'], ['↑']),
  reviewAccept: review('accept', ['A']),
  reviewEdit: review('edit', ['E']),
  reviewDescribe: review('describe', ['D']),
  reviewReject: review('reject', ['R']),
  reviewOpen: review('open', ['O']),
  reviewSelect: review('select', ['X']),
  reviewClose: review('close', ['Esc']),
  // The annotation editor's keys (mirador-annotation-editor,
  // src/hotkeys/hotkeysDefinitions.js). They work while a project is open.
  editorCreate: editor('create', ['A']),
  editorSelectTool: editor('selectTool', ['V']),
  editorRectangle: editor('rectangle', ['R']),
  editorEllipse: editor('ellipse', ['C']),
  editorPolygon: editor('polygon', ['P']),
  editorFreehand: editor('freehand', ['F']),
  editorText: editor('text', ['T']),
  editorUndo: editor('undo', ['Mod', 'Z']),
  editorRedo: editor('redo', ['Mod', 'Shift', 'Z'], ['Mod', 'Y']),
  editorDuplicate: editor('duplicate', ['Mod', 'D']),
  editorNext: editor('next', ['J']),
  editorPrevious: editor('previous', ['K']),
  editorSave: editor('save', ['Enter']),
  editorCancel: editor('cancel', ['Esc']),
  editorDelete: editor('delete', ['Delete']),
  // The manifest JSON editor (components/elements/jsonAvancedEditor.tsx).
  jsonUndo: {
    id: 'json-undo',
    context: 'json',
    keys: ['Mod', 'Z'],
    labelKey: 'shortcutHelp.json.undo',
  },
  jsonRedo: {
    id: 'json-redo',
    context: 'json',
    keys: ['Mod', 'Y'],
    altKeys: ['Mod', 'Shift', 'Z'],
    labelKey: 'shortcutHelp.json.redo',
  },
} satisfies Record<string, AppShortcut>;

/** The shortcuts of one section of the sheet, in their order above. */
export const shortcutsOf = (context: ShortcutContext): AppShortcut[] =>
  (Object.values(SHORTCUTS) as AppShortcut[]).filter(
    (shortcut) => shortcut.context === context,
  );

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

/** "?" (Shift+/ on most layouts): opens the shortcut sheet. */
export const isHelpShortcut = (event: KeyboardEvent): boolean =>
  event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey;
