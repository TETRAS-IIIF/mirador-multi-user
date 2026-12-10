import { Box, Stack } from '@mui/material';
import {
  ChangeEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import LinkIcon from '@mui/icons-material/Link';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import AlternateEmailIcon from '@mui/icons-material/AlternateEmail';
import AddLinkIcon from '@mui/icons-material/AddLink';
import CreateIcon from '@mui/icons-material/Create';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { Manifest } from '../types/types.ts';
import { User } from '../../auth/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { useFetchThumbnails } from '../customHooks/useFetchManifestThumbnails.ts';
import { useLinkManifest } from '../hooks/useLinkManifest.ts';
import { DrawerLinkManifest } from './DrawerLinkManifest.tsx';
import { uploadManifest } from '../api/uploadManifest.ts';
import {
  readLinkedManifest,
  readManifest,
} from '../utils/readLinkedManifest.ts';
import { toastError } from '../../../utils/toastError.tsx';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';
import {
  getSettingValue,
  isFileSizeOverLimit,
  isValidUrl,
  SettingKeys,
} from '../../../utils/utils.ts';
import { useAdminSettings } from '../../../utils/customHooks/useAdminSettings.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import placeholder from '../../../assets/Placeholder.svg';
import {
  LIBRARY_CHUNK,
  LibraryAction,
  LibraryGrid,
  LibraryRow,
  LibraryScroller,
  LibrarySearch,
  LibraryTile,
  LibraryToolbar,
} from '../../library/LibraryParts.tsx';
import {
  formatLibraryDate,
  MANIFESTS_PANEL,
  matchesSearch,
  sortLibraryItems,
  useLibraryPrefs,
} from '../../library/libraryUtils.ts';
import { requestManifestCreation } from '../../library/libraryBridge.ts';
import { ManifestsEmptyState } from '../../../components/elements/ListEmptyStates.tsx';
import { libraryCandidates } from '../../assistant/mentionCandidates.ts';
import { mentionToAssistant } from '../../assistant/mentionBridge.ts';
import { usePanelWindow } from '../../../components/elements/RightSideBar/panelWindow.ts';
import { toastManifestSaveError } from '../validation/toastManifestSaveError.tsx';

// Brings Mirador along: only loaded for the first preview.
const ManifestPreviewDialog = lazy(() =>
  import('./ManifestPreviewDialog.tsx').then((module) => ({
    default: module.ManifestPreviewDialog,
  })),
);

interface ManifestLibraryProps {
  manifests: Manifest[];
  user: User;
  userPersonalGroup: UserGroup;
  fetchManifestForUser: () => void;
  /** The assistant is there: manifests can be mentioned to it. */
  canMention: boolean;
}

/** The manifest's link: on MMU's file server, or the linked URL. */
const manifestLink = (manifest: Manifest) =>
  manifest.hash ? hostedFileUrl(manifest) : manifest.path;

/**
 * The Manifests panel of the side bar: the user's manifests, to add, find
 * and use, on every page.
 */
export const ManifestLibrary = ({
  manifests,
  user,
  userPersonalGroup,
  fetchManifestForUser,
  canMention,
}: ManifestLibraryProps) => {
  const { t } = useTranslation();
  // Moved to a window of its own: the clipboard needs the focused window.
  const panelWindow = usePanelWindow();
  const [{ sort, view }, updatePrefs] = useLibraryPrefs(MANIFESTS_PANEL);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(LIBRARY_CHUNK);
  const [linkOpen, setLinkOpen] = useState(false);
  const [previewed, setPreviewed] = useState<object | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const { mutateAsync, isPending } = useLinkManifest();
  const { data: settings } = useAdminSettings();
  const maxUploadSize = Number(
    getSettingValue(SettingKeys.MAX_UPLOAD_SIZE, settings),
  );

  useEffect(() => {
    fetchManifestForUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the panel is first shown
  }, []);

  useEffect(() => setShown(LIBRARY_CHUNK), [search, sort]);

  const visible = useMemo(
    () =>
      sortLibraryItems(
        manifests.filter((manifest) => matchesSearch(manifest.title, search)),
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
      await panelWindow.navigator.clipboard.writeText(manifestLink(manifest));
      toast.success(t('pathCopiedToClipboard'));
    } catch {
      toast.error(t('pathNotCopiedToClipboard'));
    }
  };

  const openLink = (manifest: Manifest) =>
    panelWindow.open(manifestLink(manifest), '_blank', 'noopener,noreferrer');

  /** Read-only viewer over the page. */
  const openPreview = async (manifest: Manifest) => {
    // Mirador only works in the app's window, not in a panel moved out.
    if (panelWindow !== window) {
      openLink(manifest);
      return;
    }
    try {
      setPreviewed(await readManifest(manifestLink(manifest)));
    } catch (error) {
      toastError(t, {
        what: t('library.manifestPreviewFailed'),
        error,
        retry: () => void openPreview(manifest),
      });
    }
  };

  /** Links an external manifest; throws so the drawer keeps the address. */
  const linkManifest = useCallback(
    async (path: string): Promise<void> => {
      let label: string | undefined;
      try {
        ({ label } = await readLinkedManifest(path));
      } catch (error) {
        // Unreachable, not public (CORS) or not a IIIF manifest.
        toast.error(t('manifestLinkUnreadable'), { duration: 10_000 });
        throw error;
      }
      try {
        await mutateAsync({
          url: path,
          rights: ITEM_RIGHTS.ADMIN,
          idCreator: user.id,
          user_group: userPersonalGroup,
          path,
          title: label ?? t('newManifest'),
        });
      } catch (error) {
        toastError(t, {
          what: t('manifestLinkingFailed'),
          error,
          inputKept: true,
        });
        throw error;
      }
      fetchManifestForUser();
      setLinkOpen(false);
      toast.success(t('manifestCreated'));
    },
    [fetchManifestForUser, mutateAsync, t, user.id, userPersonalGroup],
  );

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (
      Number.isFinite(maxUploadSize) &&
      maxUploadSize > 0 &&
      isFileSizeOverLimit(file, maxUploadSize)
    ) {
      toast.error(t('fileTooLarge', { maxSize: maxUploadSize }));
      return;
    }
    try {
      await uploadManifest({ idCreator: user.id, file });
      fetchManifestForUser();
      toast.success(t('manifestCreated'));
    } catch (error) {
      toastManifestSaveError(error, t, t('manifestUploadFailed'));
    }
  };

  const actionsOf = (manifest: Manifest): LibraryAction[] => [
    {
      key: 'copy',
      label: t('library.copyLink'),
      icon: <LinkIcon fontSize="small" />,
      onClick: () => void copyLink(manifest),
    },
    {
      key: 'preview',
      label: t('library.preview'),
      icon: <VisibilityOutlinedIcon fontSize="small" />,
      onClick: () => void openPreview(manifest),
    },
    {
      key: 'open',
      label: t('library.openManifest'),
      icon: <OpenInNewIcon fontSize="small" />,
      onClick: () => openLink(manifest),
    },
    ...(canMention
      ? [
          {
            key: 'mention',
            label: t('library.mention'),
            icon: <AlternateEmailIcon fontSize="small" />,
            onClick: () => {
              const [candidate] = libraryCandidates({
                manifests: [manifest],
              });
              if (candidate) mentionToAssistant(candidate);
            },
          },
        ]
      : []),
  ];

  const thumbnailAt = (index: number) =>
    isValidUrl(thumbnailUrls[index]) ? thumbnailUrls[index] : placeholder;

  let content;
  if (manifests.length === 0)
    content = (
      <ManifestsEmptyState
        dense
        onCreate={() => requestManifestCreation()}
        onLink={() => setLinkOpen(true)}
      />
    );
  else if (visible.length === 0)
    content = (
      <ManifestsEmptyState
        dense
        filtered
        onClearFilters={() => setSearch('')}
      />
    );
  else if (view === 'grid')
    content = (
      <LibraryGrid>
        {page.map((manifest, index) => (
          <LibraryTile
            key={manifest.id}
            thumbnail={thumbnailAt(index)}
            title={manifest.title}
            actions={actionsOf(manifest)}
            link={manifestLink(manifest)}
            onCopy={() => void copyLink(manifest)}
            onPreview={() => void openPreview(manifest)}
          />
        ))}
      </LibraryGrid>
    );
  else
    content = (
      <Box>
        {page.map((manifest, index) => (
          <LibraryRow
            key={manifest.id}
            thumbnail={thumbnailAt(index)}
            title={manifest.title}
            type={t('library.manifest')}
            date={formatLibraryDate(manifest.updated_at)}
            actions={actionsOf(manifest)}
            link={manifestLink(manifest)}
            onCopy={() => void copyLink(manifest)}
            onPreview={() => void openPreview(manifest)}
          />
        ))}
      </Box>
    );

  return (
    <Stack
      data-testid="manifest-library"
      sx={{ height: '100%', minHeight: 0, bgcolor: 'background.paper' }}
    >
      <Stack spacing={1} sx={{ px: 1.5, pt: 1.25, pb: 1 }}>
        <LibrarySearch
          placeholder={t('library.searchManifests')}
          value={search}
          onChange={setSearch}
        />
        <LibraryToolbar
          sort={sort}
          onSortChange={(next) => updatePrefs({ sort: next })}
          view={view}
          onViewChange={(next) => updatePrefs({ view: next })}
          addOptions={[
            {
              key: 'create',
              label: t('library.createManifest'),
              icon: <CreateIcon fontSize="small" />,
              onClick: requestManifestCreation,
            },
            {
              key: 'import',
              label: t('library.importManifest'),
              icon: <UploadFileIcon fontSize="small" />,
              onClick: () => fileInput.current?.click(),
            },
            {
              key: 'url',
              label: t('library.linkManifest'),
              icon: <AddLinkIcon fontSize="small" />,
              onClick: () => setLinkOpen(true),
            },
          ]}
        />
      </Stack>
      <LibraryScroller
        hasMore={shown < visible.length}
        onEndReached={() =>
          setShown((n) => Math.min(n + LIBRARY_CHUNK, visible.length))
        }
      >
        {content}
      </LibraryScroller>
      <input
        ref={fileInput}
        type="file"
        hidden
        data-testid="library-manifest-file"
        onChange={(event) => void importFile(event)}
      />
      <DrawerLinkManifest
        modalCreateManifestIsOpen={linkOpen}
        toggleModalManifestCreation={() => setLinkOpen(!linkOpen)}
        linkingManifest={linkManifest}
        isPending={isPending}
      />
      {previewed && (
        <Suspense fallback={null}>
          <ManifestPreviewDialog
            manifest={previewed}
            onClose={() => setPreviewed(null)}
            t={t}
          />
        </Suspense>
      )}
    </Stack>
  );
};
