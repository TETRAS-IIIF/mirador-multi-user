import { Box, Stack } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import LinkIcon from '@mui/icons-material/Link';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import AlternateEmailIcon from '@mui/icons-material/AlternateEmail';
import AddLinkIcon from '@mui/icons-material/AddLink';
import { Manifest } from '../types/types.ts';
import { User } from '../../auth/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { useFetchThumbnails } from '../customHooks/useFetchManifestThumbnails.ts';
import { useLinkManifest } from '../hooks/useLinkManifest.ts';
import { DrawerLinkManifest } from './DrawerLinkManifest.tsx';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';
import { isValidUrl } from '../../../utils/utils.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import placeholder from '../../../assets/Placeholder.svg';
import {
  LIBRARY_CHUNK,
  LibraryAction,
  LibraryEmpty,
  LibraryGrid,
  LibraryRow,
  LibraryScroller,
  LibrarySearch,
  LibrarySort,
  LibraryTile,
  LibraryToolbar,
  LibraryView,
} from '../../../components/elements/SidePanel/LibraryParts.tsx';
import {
  formatLibraryDate,
  sortLibraryItems,
} from '../../../components/elements/SidePanel/libraryUtils.ts';

interface LibraryManifestTabProps {
  manifests: Manifest[];
  user: User;
  userPersonalGroup: UserGroup;
  fetchManifestForUser: () => void;
}

const linkOf = (manifest: Manifest) =>
  manifest.hash ? hostedFileUrl(manifest) : manifest.path;

export const LibraryManifestTab = ({
  manifests,
  user,
  userPersonalGroup,
  fetchManifestForUser,
}: LibraryManifestTabProps) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<LibrarySort>('recent');
  const [view, setView] = useState<LibraryView>('grid');
  const [shown, setShown] = useState(LIBRARY_CHUNK);
  const [linkOpen, setLinkOpen] = useState(false);
  const { mutateAsync, isPending } = useLinkManifest();

  useEffect(() => setShown(LIBRARY_CHUNK), [search, sort]);

  const visible = useMemo(
    () =>
      sortLibraryItems(
        manifests.filter((manifest) =>
          manifest.title.toLowerCase().includes(search.trim().toLowerCase()),
        ),
        sort,
      ),
    [manifests, search, sort],
  );
  const page = useMemo(() => visible.slice(0, shown), [visible, shown]);
  const { thumbnailUrls, fetchThumbnails } = useFetchThumbnails(page);
  useEffect(() => {
    void fetchThumbnails();
  }, [fetchThumbnails]);

  const copyLink = async (manifest: Manifest) => {
    try {
      await navigator.clipboard.writeText(linkOf(manifest));
      toast.success(t('pathCopiedToClipboard'));
    } catch {
      toast.error(t('pathNotCopiedToClipboard'));
    }
  };

  const linkManifest = async (path: string) => {
    try {
      const response = await fetch(path);
      const json = await response.json();
      await mutateAsync({
        url: path,
        rights: ITEM_RIGHTS.ADMIN,
        idCreator: user.id,
        user_group: userPersonalGroup,
        path,
        title: json.label?.en?.[0] ?? t('newManifest'),
      });
      fetchManifestForUser();
      setLinkOpen(false);
      toast.success(t('manifestCreated'));
    } catch {
      toast.error(t('manifestLinkingFailed'));
    }
  };

  // Prototype: "open in project" and "mention" only say what they would do.
  const actionsOf = (manifest: Manifest): LibraryAction[] => [
    { key: 'copy', label: t('library.copyLink'), icon: <LinkIcon fontSize="small" />, onClick: () => void copyLink(manifest) },
    { key: 'open', label: t('library.openInProject'), icon: <OpenInNewIcon fontSize="small" />, onClick: () => toast(t('library.openInProject')) },
    { key: 'mention', label: t('library.mention'), icon: <AlternateEmailIcon fontSize="small" />, onClick: () => toast(t('library.mention')) },
  ];

  const thumbnailAt = (index: number) =>
    isValidUrl(thumbnailUrls[index]) ? thumbnailUrls[index] : placeholder;

  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <Stack spacing={1.25} sx={{ px: 2, pt: 1.5, pb: 1.25 }}>
        <LibrarySearch placeholder={t('library.searchManifests')} value={search} onChange={setSearch} />
        <LibraryToolbar
          sort={sort}
          onSortChange={setSort}
          view={view}
          onViewChange={setView}
          addOptions={[
            { key: 'url', label: t('library.linkManifest'), icon: <AddLinkIcon fontSize="small" />, onClick: () => setLinkOpen(true) },
          ]}
        />
      </Stack>
      <LibraryScroller onEndReached={() => setShown((n) => Math.min(n + LIBRARY_CHUNK, visible.length))}>
        {visible.length === 0 ? (
          <LibraryEmpty text={t('noMatchingManifestFilter')} />
        ) : view === 'grid' ? (
          <LibraryGrid>
            {page.map((manifest, index) => (
              <LibraryTile
                key={manifest.id}
                thumbnail={thumbnailAt(index)}
                title={manifest.title}
                actions={actionsOf(manifest)}
              />
            ))}
          </LibraryGrid>
        ) : (
          <Box>
            {page.map((manifest, index) => (
              <LibraryRow
                key={manifest.id}
                thumbnail={thumbnailAt(index)}
                title={manifest.title}
                type={t('library.manifest')}
                date={formatLibraryDate(manifest.updated_at)}
                actions={actionsOf(manifest)}
              />
            ))}
          </Box>
        )}
      </LibraryScroller>
      <DrawerLinkManifest
        modalCreateManifestIsOpen={linkOpen}
        toggleModalManifestCreation={() => setLinkOpen(!linkOpen)}
        linkingManifest={linkManifest}
        isPending={isPending}
      />
    </Stack>
  );
};
