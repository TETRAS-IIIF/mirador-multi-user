import {
  Box,
  IconButton,
  Stack,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import CollectionsBookmarkOutlinedIcon from '@mui/icons-material/CollectionsBookmarkOutlined';
import { ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UserGroup } from '../../../features/user-group/types/types.ts';
import { User } from '../../../features/auth/types/types.ts';
import { Media } from '../../../features/media/types/types.ts';
import { Manifest } from '../../../features/manifest/types/types.ts';
import { LibraryMediaTab } from '../../../features/media/component/LibraryMediaTab.tsx';
import { LibraryManifestTab } from '../../../features/manifest/component/LibraryManifestTab.tsx';

export const LIBRARY_WIDTH = 440;
const LIBRARY_STRIP_WIDTH = 44;

interface SidePanelProps {
  medias: Media[];
  manifests: Manifest[];
  children: ReactNode;
  userPersonalGroup: UserGroup;
  user: User;
  fetchMediaForUser: () => void;
  fetchManifestForUser: () => void;
  display: boolean;
}

type LibraryTab = 'media' | 'manifests';

/**
 * The page content with the Library on its right: one panel with a Media tab
 * and a Manifests tab. It is part of the layout (not an overlay), so it sits
 * to the left of the assistant dock and never covers it or the page.
 */
export const SidePanel = ({
  medias,
  manifests,
  children,
  fetchMediaForUser,
  fetchManifestForUser,
  display,
  user,
  userPersonalGroup,
}: SidePanelProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<LibraryTab>('media');

  useEffect(() => {
    if (!display) setOpen(false);
  }, [display]);

  useEffect(() => {
    if (open) {
      fetchMediaForUser();
      fetchManifestForUser();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh when the panel opens
  }, [open]);

  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', width: '100%' }}>
      <Box sx={{ flexGrow: 1, minWidth: 0, padding: 2 }}>{children}</Box>

      {display && !open && (
        <Stack
          data-testid="library-strip"
          sx={{
            position: 'sticky',
            top: 16,
            width: LIBRARY_STRIP_WIDTH,
            height: 'calc(100vh - 50px)',
            borderRadius: 1,
            boxShadow: 1,
            flexShrink: 0,
            alignItems: 'center',
            pt: 1.5,
            borderLeft: 1,
            borderColor: 'divider',
            bgcolor: 'background.paper',
          }}
        >
          <Tooltip title={t('library.open')} placement="left">
            <IconButton
              color="primary"
              aria-label={t('library.open')}
              onClick={() => setOpen(true)}
            >
              <CollectionsBookmarkOutlinedIcon />
            </IconButton>
          </Tooltip>
          <Typography
            variant="caption"
            color="primary"
            onClick={() => setOpen(true)}
            sx={{
              writingMode: 'vertical-rl',
              mt: 0.5,
              cursor: 'pointer',
              fontWeight: 600,
              letterSpacing: 1,
            }}
          >
            {t('library.title')}
          </Typography>
        </Stack>
      )}

      {display && open && (
        <Stack
          data-testid="library-panel"
          sx={{
            position: 'sticky',
            top: 16,
            width: LIBRARY_WIDTH,
            height: 'calc(100vh - 50px)',
            borderRadius: 1,
            boxShadow: 1,
            flexShrink: 0,
            borderLeft: 1,
            borderColor: 'divider',
            bgcolor: 'background.paper',
          }}
        >
          <Stack direction="row" sx={{ alignItems: 'center', px: 2, pt: 1, gap: 1 }}>
            <CollectionsBookmarkOutlinedIcon color="primary" fontSize="small" />
            <Typography variant="subtitle1" sx={{ fontWeight: 600, flexGrow: 1 }}>
              {t('library.title')}
            </Typography>
            <Tooltip title={t('library.close')}>
              <IconButton
                size="small"
                aria-label={t('library.close')}
                onClick={() => setOpen(false)}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
          <Tabs
            value={tab}
            onChange={(_event, next: LibraryTab) => setTab(next)}
            variant="fullWidth"
            sx={{ borderBottom: 1, borderColor: 'divider', minHeight: 40 }}
          >
            <Tab
              value="media"
              label={`${t('library.media')} (${medias.length})`}
              sx={{ minHeight: 40 }}
            />
            <Tab
              value="manifests"
              label={`${t('library.manifests')} (${manifests.length})`}
              sx={{ minHeight: 40 }}
            />
          </Tabs>
          <Box sx={{ flexGrow: 1, minHeight: 0, '& > div': { height: '100%' } }}>
            {tab === 'media' ? (
              <LibraryMediaTab
                medias={medias}
                user={user}
                userPersonalGroup={userPersonalGroup}
                fetchMediaForUser={fetchMediaForUser}
              />
            ) : (
              <LibraryManifestTab
                manifests={manifests}
                user={user}
                userPersonalGroup={userPersonalGroup}
                fetchManifestForUser={fetchManifestForUser}
              />
            )}
          </Box>
        </Stack>
      )}
    </Box>
  );
};
