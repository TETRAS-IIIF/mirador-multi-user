import { Box, Tab, Tabs } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Media } from '../media/types/types.ts';
import { Manifest } from '../manifest/types/types.ts';
import { User } from '../auth/types/types.ts';
import { UserGroup } from '../user-group/types/types.ts';
import { LibraryMediaTab } from '../media/component/LibraryMediaTab.tsx';
import { LibraryManifestTab } from '../manifest/component/LibraryManifestTab.tsx';
import {
  type LibraryPrefs,
  readLibraryPrefs,
  storeLibraryPrefs,
} from './libraryUtils.ts';

export const LIBRARY_PANEL = 'library';

interface LibraryPanelProps {
  medias: Media[];
  manifests: Manifest[];
  user: User;
  userPersonalGroup: UserGroup;
  fetchMediaForUser: () => void;
  fetchManifestForUser: () => void;
  /** The assistant is there: tiles can be mentioned to it. */
  canMention: boolean;
}

/**
 * The Library panel of the side bar: the user's media and manifests, in
 * two tabs, on every page. Replaces the project's Media / Manifests drawers.
 */
export function LibraryPanel({
  medias,
  manifests,
  user,
  userPersonalGroup,
  fetchMediaForUser,
  fetchManifestForUser,
  canMention,
}: LibraryPanelProps) {
  const { t } = useTranslation();
  const [prefs, setPrefs] = useState<LibraryPrefs>(readLibraryPrefs);
  const update = (change: Partial<LibraryPrefs>) =>
    setPrefs((prev) => {
      const next = { ...prev, ...change };
      storeLibraryPrefs(next);
      return next;
    });
  const shared = {
    sort: prefs.sort,
    onSortChange: (sort: LibraryPrefs['sort']) => update({ sort }),
    view: prefs.view,
    onViewChange: (view: LibraryPrefs['view']) => update({ view }),
    user,
    userPersonalGroup,
    canMention,
  };

  return (
    <Box
      data-testid="library-panel"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        bgcolor: 'background.paper',
      }}
    >
      <Tabs
        value={prefs.tab}
        onChange={(_event, tab) => update({ tab })}
        variant="fullWidth"
        sx={{
          minHeight: 36,
          flexShrink: 0,
          borderBottom: 1,
          borderColor: 'divider',
          '& .MuiTab-root': { minHeight: 36, py: 0.5 },
        }}
      >
        <Tab
          value="media"
          label={`${t('library.media')} (${medias.length})`}
          id="library-tab-media"
          aria-controls="library-tabpanel-media"
        />
        <Tab
          value="manifests"
          label={`${t('library.manifests')} (${manifests.length})`}
          id="library-tab-manifests"
          aria-controls="library-tabpanel-manifests"
        />
      </Tabs>
      <Box
        role="tabpanel"
        id={`library-tabpanel-${prefs.tab}`}
        aria-labelledby={`library-tab-${prefs.tab}`}
        sx={{
          flex: 1,
          minHeight: 0,
          '& > [data-testid="media-drop-zone"]': { height: '100%' },
        }}
      >
        {prefs.tab === 'media' ? (
          <LibraryMediaTab
            {...shared}
            medias={medias}
            fetchMediaForUser={fetchMediaForUser}
          />
        ) : (
          <LibraryManifestTab
            {...shared}
            manifests={manifests}
            fetchManifestForUser={fetchManifestForUser}
          />
        )}
      </Box>
    </Box>
  );
}
