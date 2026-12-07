import { runPageAction } from '../assistant/uiBridge.ts';
import type { Media } from '../media/types/types.ts';

/**
 * The Manifests panel's "Create a manifest": the creation form lives on the
 * Manifests page. Asked from another page, the app goes there and the page
 * opens the form once it is shown.
 */
type OpenCreation = (medias?: Media[]) => void;

let openCreation: OpenCreation | null = null;
let pending: { medias?: Media[] } | null = null;

/** Called by the Manifests page while it is shown. */
export function registerManifestCreation(open: OpenCreation) {
  openCreation = open;
  if (pending) {
    const { medias } = pending;
    pending = null;
    open(medias);
  }
  return () => {
    if (openCreation === open) openCreation = null;
  };
}

/**
 * Opens the creation wizard. With `medias` (the media library's "Create
 * manifest from selection"), it starts at the order step with one canvas
 * per media, in the order given.
 */
export function requestManifestCreation(medias?: Media[]) {
  // Also used as a click handler: an event is not a list of media.
  if (!Array.isArray(medias)) medias = undefined;
  if (openCreation) {
    openCreation(medias);
    return;
  }
  pending = { medias };
  void runPageAction('navigate', { page: 'manifests' });
}
