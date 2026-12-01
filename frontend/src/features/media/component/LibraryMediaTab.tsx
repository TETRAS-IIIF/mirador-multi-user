import { Box, Stack, Typography } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import LinkIcon from '@mui/icons-material/Link';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import EditNoteIcon from '@mui/icons-material/EditNote';
import AlternateEmailIcon from '@mui/icons-material/AlternateEmail';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DriveFolderUploadIcon from '@mui/icons-material/DriveFolderUpload';
import AddLinkIcon from '@mui/icons-material/AddLink';
import OndemandVideoIcon from '@mui/icons-material/OndemandVideo';
import ImageIcon from '@mui/icons-material/Image';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import { Media } from '../types/types.ts';
import { User } from '../../auth/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { hostedFileUrl, mediaThumbnailUrl } from '../../../utils/mediaUrls.ts';
import placeholder from '../../../assets/Placeholder.svg';
import videoPlaceHolder from '../../../assets/video_placeholder.webp';
import otherPlaceHolder from '../../../assets/other_placeholder.webp';
import { useUploadMedias } from '../hooks/useUploadMedias.tsx';
import { createMediaLink } from '../api/createMediaWithLink.ts';
import { MediaDropZone } from './MediaDropZone.tsx';
import { VisuallyHiddenInput } from './VisuallyHiddenInput.tsx';
import { DrawerLinkMedia } from './DrawerLinkMedia.tsx';
import {
  LIBRARY_CHUNK,
  LibraryAction,
  LibraryEmpty,
  LibraryFilterChips,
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

type MediaFilter = 'all' | MEDIA_TYPES.IMAGE | MEDIA_TYPES.VIDEO | MEDIA_TYPES.OTHER;

interface LibraryMediaTabProps {
  medias: Media[];
  user: User;
  userPersonalGroup: UserGroup;
  fetchMediaForUser: () => void;
}

const thumbnailOf = (media: Media): string => {
  if (media.mediaTypes === MEDIA_TYPES.IMAGE) {
    return media.hash ? mediaThumbnailUrl(media) : media.thumbnailUrl || placeholder;
  }
  if (media.mediaTypes === MEDIA_TYPES.VIDEO) {
    return media.hash ? mediaThumbnailUrl(media) : media.thumbnailUrl || videoPlaceHolder;
  }
  return otherPlaceHolder;
};

const badgeOf = (media: Media) => {
  if (media.mediaTypes === MEDIA_TYPES.VIDEO) return <OndemandVideoIcon />;
  if (media.mediaTypes === MEDIA_TYPES.IMAGE) return <ImageIcon />;
  return <InsertDriveFileIcon />;
};

const linkOf = (media: Media) => (media.path ? hostedFileUrl(media) : media.url);

export const LibraryMediaTab = ({
  medias,
  user,
  userPersonalGroup,
  fetchMediaForUser,
}: LibraryMediaTabProps) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [sort, setSort] = useState<LibrarySort>('recent');
  const [view, setView] = useState<LibraryView>('grid');
  const [shown, setShown] = useState(LIBRARY_CHUNK);
  const [linkOpen, setLinkOpen] = useState(false);

  useEffect(() => setShown(LIBRARY_CHUNK), [search, filter, sort]);

  const matching = useMemo(
    () =>
      medias.filter((media) =>
        media.title.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [medias, search],
  );

  const countOf = (type: MediaFilter) =>
    type === 'all'
      ? matching.length
      : matching.filter((media) =>
          type === MEDIA_TYPES.OTHER
            ? media.mediaTypes !== MEDIA_TYPES.IMAGE &&
              media.mediaTypes !== MEDIA_TYPES.VIDEO
            : media.mediaTypes === type,
        ).length;

  const visible = useMemo(() => {
    const filtered =
      filter === 'all'
        ? matching
        : matching.filter((media) =>
            filter === MEDIA_TYPES.OTHER
              ? media.mediaTypes !== MEDIA_TYPES.IMAGE &&
                media.mediaTypes !== MEDIA_TYPES.VIDEO
              : media.mediaTypes === filter,
          );
    return sortLibraryItems(filtered, sort);
  }, [matching, filter, sort]);

  const { uploadFiles, isUploading, openFilePicker, openFolderPicker, fileInputProps, folderInputProps } =
    useUploadMedias({
      userId: user.id,
      userPersonalGroup,
      onUploaded: fetchMediaForUser,
    });

  const copyLink = async (media: Media) => {
    try {
      await navigator.clipboard.writeText(linkOf(media));
      toast.success(t('pathCopiedToClipboard'));
    } catch {
      toast.error(t('pathNotCopiedToClipboard'));
    }
  };

  // Prototype: the last three actions only say what they would do.
  const actionsOf = (media: Media): LibraryAction[] => [
    { key: 'copy', label: t('library.copyLink'), icon: <LinkIcon fontSize="small" />, onClick: () => void copyLink(media) },
    { key: 'preview', label: t('library.preview'), icon: <VisibilityOutlinedIcon fontSize="small" />, onClick: () => window.open(linkOf(media), '_blank', 'noopener') },
    { key: 'annotate', label: t('library.useInAnnotation'), icon: <EditNoteIcon fontSize="small" />, onClick: () => toast(t('library.useInAnnotation')) },
    { key: 'mention', label: t('library.mention'), icon: <AlternateEmailIcon fontSize="small" />, onClick: () => toast(t('library.mention')) },
  ];

  const typeLabel = (media: Media) =>
    media.mediaTypes === MEDIA_TYPES.IMAGE
      ? t('library.image')
      : media.mediaTypes === MEDIA_TYPES.VIDEO
        ? t('library.video')
        : t('library.other');

  return (
    <MediaDropZone onFilesDropped={uploadFiles}>
      <Stack sx={{ height: '100%', minHeight: 0 }}>
        <Stack spacing={1.25} sx={{ px: 2, pt: 1.5, pb: 1.25 }}>
          <LibrarySearch placeholder={t('library.searchMedia')} value={search} onChange={setSearch} />
          <LibraryFilterChips<MediaFilter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: t('library.all'), count: countOf('all') },
              { value: MEDIA_TYPES.IMAGE, label: t('library.images'), count: countOf(MEDIA_TYPES.IMAGE) },
              { value: MEDIA_TYPES.VIDEO, label: t('library.videos'), count: countOf(MEDIA_TYPES.VIDEO) },
              { value: MEDIA_TYPES.OTHER, label: t('library.others'), count: countOf(MEDIA_TYPES.OTHER) },
            ]}
          />
          <LibraryToolbar
            sort={sort}
            onSortChange={setSort}
            view={view}
            onViewChange={setView}
            addOptions={[
              { key: 'files', label: t('library.uploadFiles'), icon: <UploadFileIcon fontSize="small" />, onClick: openFilePicker, disabled: isUploading },
              { key: 'folder', label: t('library.uploadFolder'), icon: <DriveFolderUploadIcon fontSize="small" />, onClick: openFolderPicker, disabled: isUploading },
              { key: 'url', label: t('library.addFromUrl'), icon: <AddLinkIcon fontSize="small" />, onClick: () => setLinkOpen(true) },
            ]}
          />
        </Stack>
        <LibraryScroller onEndReached={() => setShown((n) => Math.min(n + LIBRARY_CHUNK, visible.length))}>
          {medias.length === 0 ? (
            <LibraryEmpty text={t('noMediaYet')} />
          ) : visible.length === 0 ? (
            <LibraryEmpty text={t('noMatchingMediaFilter')} />
          ) : view === 'grid' ? (
            <LibraryGrid>
              {visible.slice(0, shown).map((media) => (
                <LibraryTile
                  key={media.id}
                  thumbnail={thumbnailOf(media)}
                  title={media.title}
                  badge={badgeOf(media)}
                  actions={actionsOf(media)}
                />
              ))}
            </LibraryGrid>
          ) : (
            <Box>
              {visible.slice(0, shown).map((media) => (
                <LibraryRow
                  key={media.id}
                  thumbnail={thumbnailOf(media)}
                  title={media.title}
                  type={typeLabel(media)}
                  date={formatLibraryDate(media.updated_at)}
                  actions={actionsOf(media)}
                />
              ))}
            </Box>
          )}
        </LibraryScroller>
        <Box
          sx={{
            m: 1.5,
            mt: 0.5,
            p: 1,
            border: '1px dashed',
            borderColor: 'divider',
            borderRadius: 1,
            textAlign: 'center',
          }}
        >
          <Typography variant="caption" color="text.secondary">
            {t('library.dropHint')}
          </Typography>
        </Box>
      </Stack>
      <VisuallyHiddenInput {...fileInputProps} />
      <VisuallyHiddenInput {...folderInputProps} />
      <DrawerLinkMedia
        isPending={false}
        toggleModalMediaCreation={() => setLinkOpen(!linkOpen)}
        CreateMediaWithLink={async (link: string) => {
          await createMediaLink({ url: link, idCreator: user.id, user_group: userPersonalGroup });
          fetchMediaForUser();
        }}
        modalCreateMediaIsOpen={linkOpen}
      />
    </MediaDropZone>
  );
};
