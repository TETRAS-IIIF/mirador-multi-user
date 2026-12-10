import { ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import {
  BlockerFunction,
  UNSAFE_DataRouterContext,
  useBlocker,
} from 'react-router-dom';
import { DiscardChangesDialog } from './DiscardChangesDialog.tsx';
import { parseAppPath } from '../../routes/appPaths.ts';
import { NavigationGuardContext } from '../../utils/customHooks/useUnsavedChangesGuard.tsx';

/**
 * The view a path shows, for the guard: the menu section, plus the open
 * project (its workspace is a view of its own). Other ids under a section
 * (`/app/manifests/:id`, a dialog over the list) keep the same view, so its
 * editors stay mounted.
 */
const viewOf = (pathname: string): string => {
  const route = parseAppPath(pathname);
  return route ? `${route.content}:${route.projectId ?? ''}` : pathname;
};

/** Blocks a change of view while `when`, and asks first. */
const NavigationBlocker = ({ when }: { when: boolean }) => {
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      when &&
      viewOf(currentLocation.pathname) !== viewOf(nextLocation.pathname),
    [when],
  );
  const blocker = useBlocker(shouldBlock);

  // Saved or discarded meanwhile: nothing left to ask about.
  useEffect(() => {
    if (blocker.state === 'blocked' && !when) blocker.reset();
  }, [blocker, when]);

  return (
    <DiscardChangesDialog
      open={blocker.state === 'blocked'}
      onKeepEditing={() => blocker.reset?.()}
      onDiscard={() => blocker.proceed?.()}
    />
  );
};

/**
 * Asks before an in-app navigation (menu, links, the assistant, browser back
 * and forward) leaves the view while an editor below holds unsaved changes
 * (see `useUnsavedChangesGuard`). Needs a data router (`createBrowserRouter`)
 * to block; under a plain `<Router>` (some tests) it only lets editors
 * register.
 */
export const NavigationGuardProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const [dirtySources, setDirtySources] = useState(0);
  const register = useCallback(() => {
    setDirtySources((count) => count + 1);
    return () => setDirtySources((count) => count - 1);
  }, []);
  const inDataRouter = useContext(UNSAFE_DataRouterContext) !== null;

  return (
    <NavigationGuardContext.Provider value={register}>
      {children}
      {inDataRouter && <NavigationBlocker when={dirtySources > 0} />}
    </NavigationGuardContext.Provider>
  );
};
