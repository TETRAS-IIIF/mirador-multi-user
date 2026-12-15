import { AuthRoutes } from '../features/auth/routes';
import { MiradorPublicExposed } from '../features/mirador/MIradorPublicExposed.tsx';
import { MailConfirmation } from '../features/auth/components/MailConfirmation.tsx';
import { ResetPassword } from '../features/auth/components/resetPassword.tsx';
import ForgotPassword from '../features/auth/components/forgotPassword.tsx';
import { Terms } from '../features/miscellaneous/Terms';
import { Consent } from '../features/miscellaneous/Consent';
import { Disconnect } from '../features/miscellaneous/Disconnect.tsx';
import { Impersonate } from '../features/admin/components/Impersonate.tsx';
import { ExplorePage } from '../features/explore/ExplorePage.tsx';

export const publicRoutes = [
  {
    path: '/auth/*',
    element: <AuthRoutes />,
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
    path: '/token/*',
    element: <MailConfirmation />,
  },
  {
    path: '/reset-password/*',
    element: <ResetPassword />,
  },
  {
    path: '/forgot-password/*',
    element: <ForgotPassword />,
  },
  {
    path: '/terms/*',
    element: <Terms />,
  },
  {
    path: '/consent/*',
    element: <Consent />,
  },
  {
    path: '/disconnect/*',
    element: <Disconnect />,
  },
  {
    path: '/impersonate/*',
    element: <Impersonate />,
  },
];
