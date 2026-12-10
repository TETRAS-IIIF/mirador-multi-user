import {
  createContext,
  ReactNode,
  Suspense,
  useContext,
  useState,
} from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { LoadingSpinner } from '../components/elements/loadingSpinner.tsx';
import { queryClient } from '../lib/react-query.ts';
import { QueryClientProvider } from '@tanstack/react-query';
import { Box } from '@mui/material';

// The app's routes are declared with `useRoutes` in `AppRoutes`, below one
// catch-all route. A data router (rather than `<BrowserRouter>`) lets editors
// block navigation while they hold unsaved changes (`useBlocker`).
const AppContentContext = createContext<ReactNode>(null);
const AppContent = () => <>{useContext(AppContentContext)}</>;

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [router] = useState(() =>
    createBrowserRouter([{ path: '*', Component: AppContent }]),
  );
  return (
    <Suspense
      fallback={
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '100vh',
          }}
        >
          <LoadingSpinner />
        </Box>
      }
    >
      {' '}
      <QueryClientProvider client={queryClient}>
        <AppContentContext.Provider value={children}>
          <RouterProvider router={router} />
        </AppContentContext.Provider>
      </QueryClientProvider>
    </Suspense>
  );
};
