import { Navigate } from 'react-router-dom';
import { MainContent } from '../features/miscellaneous/MainContent.tsx';
import { MiradorPublicExposed } from '../features/mirador/MIradorPublicExposed.tsx';
import { MiradorManifestExposed } from '../features/mirador/MiradorManifestExposed';
import { MailConfirmation } from '../features/auth/components/MailConfirmation.tsx';
import { Terms } from '../features/miscellaneous/Terms.tsx';
import { Impersonate } from '../features/admin/components/Impersonate.tsx';
import { HOME_PATH } from './appPaths.ts';
import { ExplorePage } from '../features/explore/ExplorePage.tsx';

export const protectedRoutes = [
  // The old address of the whole app, kept for bookmarks and links.
  {
    path: '/app/my-projects/*',
    element: <Navigate to={HOME_PATH} replace />,
  },
  // Every main view (see `appPaths.ts`). One route, so the page stays mounted
  // (and a project's workspace open) while the URL changes.
  {
    path: '/app/*',
    element: <MainContent />,
  },
  {
    path: '/mirador/*',
    element: <MiradorPublicExposed />,
  },
  {
    path: '/explore',
    element: <ExplorePage />,
  },
  {
    path: '/manifest/*',
    element: <MiradorManifestExposed />,
  },
  {
    path: '/token/*',
    element: <MailConfirmation />,
  },
  {
    path: '/terms/*',
    element: <Terms />,
  },
  {
    path: '/impersonate/*',
    element: <Impersonate />,
  },
  { path: '*', element: <Navigate to={HOME_PATH} replace /> },
];
