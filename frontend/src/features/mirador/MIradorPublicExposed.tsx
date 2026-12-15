import { useEffect, useRef, useState } from 'react';
import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import './style/mirador.css';
import { Box, Grid, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import Mirador from 'mirador';
import { getMiradorViewer, MiradorMode } from './MiradorUtils.ts';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';
import { ReportSnapshotButton } from '../moderation/components/ReportSnapshotButton.tsx';
import { snapshotHashFromPath } from '../moderation/api/moderation.ts';

/**
 * Hash of the snapshot in a public page path,
 * `/mirador/<hash>/workspace.json` (the path shared links have always had).
 */
const snapshotHashFromPath = (pathname: string): string | undefined => {
  const match = pathname.match(/\/mirador\/([^/?#]+)/);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
};

/** The backend route serving a published snapshot's workspace. */
const snapshotWorkspaceUrl = (hash: string): string =>
  `${import.meta.env.VITE_BACKEND_URL}/snapshots/${encodeURIComponent(hash)}`;

type LoadError = 'notFound' | 'failed';

/** The published workspace, served by the backend. */
const PublicSnapshotViewer = () => {
  const { t } = useTranslation();
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const [viewer, setViewer] = useState<any>(undefined);
  const [error, setError] = useState<LoadError | undefined>(undefined);

  useEffect(() => {
    const fetchAndSetupMirador = async () => {
      const hash = snapshotHashFromPath(window.location.pathname);
      if (!hash) {
        setError('notFound');
        return;
      }
      try {
        const response = await fetch(snapshotWorkspaceUrl(hash), {
          method: 'GET',
        });
        if (!response.ok) {
          setError(response.status === 404 ? 'notFound' : 'failed');
          return;
        }
        const miradorWorkspace = await response.json();
        if (viewerRef.current) {
          let loadingMiradorViewer;
          // First displaying of the viewer
          if (!viewer) {
            loadingMiradorViewer = getMiradorViewer(
              MiradorMode.SNAPSHOT,
              viewerRef.current.id,
              navigator.language.split('-')[0],
              undefined,
            );
          }

          if (loadingMiradorViewer && miradorWorkspace) {
            // Load state only if it is not empty
            loadingMiradorViewer.store.dispatch(
              Mirador.actions.importMiradorState(miradorWorkspace.workspace),
            );
          }
          setViewer(loadingMiradorViewer);
        }
      } catch (error) {
        console.error('Error fetching mirador workspace:', error);
        setError('failed');
      }
    };

    fetchAndSetupMirador();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the viewer is created by this effect; adding it would re-create it
  }, []);

  if (error) {
    return (
      <Grid
        container
        sx={{ justifyContent: 'center', alignItems: 'center', p: 4 }}
      >
        <Typography variant="h6" component="p" role="status">
          {t(
            error === 'notFound'
              ? 'snapshotPublic_notFound'
              : 'snapshotPublic_loadFailed',
          )}
        </Typography>
      </Grid>
    );
  }

  return (
    <Grid>
      <div ref={viewerRef} id="mirador"></div>
    </Grid>
  );
};

/**
 * Public page of a published snapshot (`/mirador/<hash>/workspace.json`).
 * When the instance has turned publishing off, it says so instead of loading
 * the workspace.
 */
export const MiradorPublicExposed = () => {
  const { t } = useTranslation();
  const { publishAllowed, isLoading } = usePublishSettings();

  if (isLoading) return null;
  if (!publishAllowed) {
    return (
      <Grid
        container
        sx={{ justifyContent: 'center', alignItems: 'center', p: 4 }}
      >
        <Typography variant="h6" component="p" role="status">
          {t('publishing_disabled')}
        </Typography>
      </Grid>
    );
  }
  const hash = snapshotHashFromPath(window.location.pathname);
  return (
    <>
      <PublicSnapshotViewer />
      {hash && (
        <Box sx={{ position: 'fixed', left: 8, bottom: 8, zIndex: 1300 }}>
          <ReportSnapshotButton hash={hash} />
        </Box>
      )}
    </>
  );
};
