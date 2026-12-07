import { runPageAction } from '../assistant/uiBridge.ts';

/**
 * The Manifests panel's "Create a manifest": the creation form lives on the
 * Manifests page. Asked from another page, the app goes there and the page
 * opens the form once it is shown.
 */
let openCreation: (() => void) | null = null;
let pending = false;

/** Called by the Manifests page while it is shown. */
export function registerManifestCreation(open: () => void) {
  openCreation = open;
  if (pending) {
    pending = false;
    open();
  }
  return () => {
    if (openCreation === open) openCreation = null;
  };
}

export function requestManifestCreation() {
  if (openCreation) {
    openCreation();
    return;
  }
  pending = true;
  void runPageAction('navigate', { page: 'manifests' });
}
