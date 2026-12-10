import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { DiscardChangesDialog } from '../../components/elements/DiscardChangesDialog.tsx';

/**
 * Set by `MMUModal`: content inside a modal tells it whether it holds unsaved
 * changes, so the modal asks before closing on Escape, backdrop or its close
 * button.
 */
export const UnsavedChangesContext = createContext<
  ((isDirty: boolean) => void) | null
>(null);

/**
 * Asks "Discard unsaved changes?" before running a close action while dirty.
 * Render `confirmDialog` next to the guarded content.
 */
export const useDiscardConfirm = (isDirty: boolean) => {
  const [pendingClose, setPendingClose] = useState<(() => void) | null>(null);

  const requestClose = useCallback(
    (close: () => void) => {
      if (isDirty) {
        setPendingClose(() => close);
      } else {
        close();
      }
    },
    [isDirty],
  );

  const confirmDialog: ReactNode = (
    <DiscardChangesDialog
      open={pendingClose !== null}
      onKeepEditing={() => setPendingClose(null)}
      onDiscard={() => {
        const close = pendingClose;
        setPendingClose(null);
        close?.();
      }}
    />
  );

  return { requestClose, confirmDialog };
};

/**
 * Set by `NavigationGuardProvider` (`components/elements/NavigationGuard.tsx`):
 * registers a source of unsaved changes while it is dirty, and returns its
 * unregistration.
 */
export const NavigationGuardContext = createContext<(() => () => void) | null>(
  null,
);

interface UnsavedChangesGuardOptions {
  /**
   * Also ask before an in-app navigation leaves the view (default `true`).
   * Off for content saved on leave, such as a project's workspace.
   */
  blockNavigation?: boolean;
}

/**
 * Guards unsaved changes while `isDirty` is true:
 * - the browser asks before leaving or reloading the page;
 * - the app asks before going to another view (`NavigationGuardProvider`);
 * - an enclosing `MMUModal` asks before closing;
 * - `requestClose(close)` asks before running `close` (render `confirmDialog`).
 */
export const useUnsavedChangesGuard = (
  isDirty: boolean,
  { blockNavigation = true }: UnsavedChangesGuardOptions = {},
) => {
  const reportToModal = useContext(UnsavedChangesContext);
  const registerWithNavigation = useContext(NavigationGuardContext);

  useEffect(() => {
    if (!registerWithNavigation || !blockNavigation || !isDirty) return;
    return registerWithNavigation();
  }, [registerWithNavigation, blockNavigation, isDirty]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Still needed by some browsers to show the prompt.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (!reportToModal) return;
    reportToModal(isDirty);
    return () => reportToModal(false);
  }, [reportToModal, isDirty]);

  return useDiscardConfirm(isDirty);
};
