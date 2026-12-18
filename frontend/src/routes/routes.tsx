import { Landing } from '../features/miscellaneous/Landing.tsx';
import { useLocation, useRoutes } from 'react-router-dom';
import { protectedRoutes } from './protectedRoutes.tsx';
import { publicRoutes } from './publicRoutes.tsx';
import storage from '../utils/storage.ts';
import { Grid } from '@mui/material';
import { ErrorBoundary } from '../components/elements/ErrorBoundary.tsx';
import { NavigationGuardProvider } from '../components/elements/NavigationGuard.tsx';

export function AppRoutes() {
  const token = storage.getToken();

  const commonRoutes = [
    {
      path: '/*',
      element: <Landing />,
    },
  ];

  let routes;
  if (token) {
    routes = protectedRoutes;
  } else {
    routes = [...publicRoutes, ...commonRoutes];
  }

  const content = useRoutes(routes);
  const { pathname } = useLocation();

  return (
    <NavigationGuardProvider>
      <Grid sx={{ minHeight: '100vh' }}>
        <ErrorBoundary resetKey={pathname}>{content}</ErrorBoundary>
      </Grid>
    </NavigationGuardProvider>
  );
}
