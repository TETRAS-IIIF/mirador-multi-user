import { runPageAction } from '../assistant/uiBridge.ts';

/**
 * "New project" asked from outside the Projects page (the search box): the
 * creation form lives on the Projects page. The app goes there and the page
 * opens the form once it is shown.
 */
let openCreation: (() => void) | null = null;
let pending = false;

/** Called by the Projects page while it is shown. */
export function registerProjectCreation(open: () => void) {
  openCreation = open;
  if (pending) {
    pending = false;
    open();
  }
  return () => {
    if (openCreation === open) openCreation = null;
  };
}

export function requestProjectCreation() {
  if (openCreation) {
    openCreation();
    return;
  }
  pending = true;
  void runPageAction('navigate', { page: 'projects' });
}
