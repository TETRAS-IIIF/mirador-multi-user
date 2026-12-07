import { type RefObject, useEffect, useRef } from 'react';

export interface ReviewKeyHandlers {
  next: () => void;
  previous: () => void;
  accept: () => void;
  reject: () => void;
  edit: () => void;
  describe: () => void;
  open: () => void;
  toggleSelect: () => void;
  close: () => void;
}

/** Keys where typing must not trigger a shortcut. */
const EDITABLE =
  'input, textarea, select, [contenteditable="true"], [role="dialog"], .monaco-editor';

export const isTyping = (target: EventTarget | null) =>
  target instanceof Element && target.closest(EDITABLE) !== null;

/** Shortcut of a key, or null. Modifier keys disable shortcuts. */
export const reviewAction = (
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): keyof ReviewKeyHandlers | null => {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  switch (event.key) {
    case 'j':
    case 'J':
    case 'ArrowDown':
      return 'next';
    case 'k':
    case 'K':
    case 'ArrowUp':
      return 'previous';
    case 'a':
    case 'A':
      return 'accept';
    case 'r':
    case 'R':
      return 'reject';
    case 'e':
    case 'E':
      return 'edit';
    case 'd':
    case 'D':
      return 'describe';
    case 'o':
    case 'O':
      return 'open';
    case 'x':
    case 'X':
      return 'toggleSelect';
    case 'Escape':
      return 'close';
    default:
      return null;
  }
};

/**
 * Review shortcuts, the same in every review list (annotations page, review
 * queue): J / K or arrows, A, R, E, D, O, X, Esc.
 * Ignored while typing (search box, editor) or when a dialog is open.
 * `scope`: an element of the list, so the keys are read in the window it
 * is shown in (a side-bar panel can be in a window of its own).
 */
export const useReviewKeyboard = (
  active: boolean,
  handlers: ReviewKeyHandlers,
  scope?: RefObject<HTMLElement | null>,
) => {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!active) return undefined;
    const doc = scope?.current?.ownerDocument ?? document;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTyping(event.target)) return;
      // A dialog, menu or select list is open: its keys come first.
      if (doc.querySelector('.MuiModal-root')) return;
      const action = reviewAction(event);
      if (!action) return;
      event.preventDefault();
      ref.current[action]();
    };
    doc.addEventListener('keydown', onKeyDown);
    return () => doc.removeEventListener('keydown', onKeyDown);
  }, [active, scope]);
};
