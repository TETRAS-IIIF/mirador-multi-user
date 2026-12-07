import { openAssistantDock } from './manifestFormBridge.ts';

/**
 * "Start an assistant job" asked from outside the assistant (the search
 * box): the job dialog lives in the assistant panel, which mounts the first
 * time it is shown. The panel is shown and opens the dialog once it is there.
 */
let openDialog: (() => void) | null = null;
let pending = false;

/** Called by the assistant panel while a project is open in it. */
export function registerJobDialog(open: () => void) {
  openDialog = open;
  if (pending) {
    pending = false;
    open();
  }
  return () => {
    if (openDialog === open) openDialog = null;
  };
}

export function requestAssistantJob() {
  openAssistantDock();
  if (openDialog) {
    openDialog();
    return;
  }
  pending = true;
}
