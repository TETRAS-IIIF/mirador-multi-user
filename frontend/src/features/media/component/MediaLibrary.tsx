import { Box, Stack, Typography } from '@mui/material';
import { MouseEvent, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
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
import DescriptionIcon from '@mui/icons-material/Description';
import { Media } from '../types/types.ts';
import { User } from '../../auth/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';
import { thumbnailOf } from '../utils/mediaThumbnail.ts';
import { useUploadMedias } from '../hooks/useUploadMedias.tsx';
import { MediaEmptyState } from '../../../components/elements/ListEmptyStates.tsx';
import { createMediaLink } from '../api/createMediaWithLink.ts';
import { isHTMLMediaFile } from '../utils/utils.ts';
import { MediaDropZone } from './MediaDropZone.tsx';
import { VisuallyHiddenInput } from './VisuallyHiddenInput.tsx';
import { DrawerLinkMedia } from './DrawerLinkMedia.tsx';
import { DraggableResizablePopover } from './DraggableResizablePopover.tsx';
import {
  LIBRARY_CHUNK,
  LibraryAction,
  LibraryFilterChips,
  LibraryGrid,
  LibraryRow,
  LibraryScroller,
  LibrarySearch,
  LibraryTile,
  LibraryToolbar,
} from '../../library/LibraryParts.tsx';
import {
  formatLibraryDate,
  MEDIA_PANEL,
  matchesSearch,
  sortLibraryItems,
  useLibraryPrefs,
} from '../../library/libraryUtils.ts';
import { libraryCandidates } from '../../assistant/mentionCandidates.ts';
import {
  draggedMediaOf,
  MEDIA_DRAG_TYPE,
} from '../../manifest/utils/mediaToCanvas.ts';
import { mentionToAssistant } from '../../assistant/mentionBridge.ts';
import { usePanelWindow } from '../../../components/elements/RightSideBar/panelWindow.ts';

type MediaFilter =
  'all' | MEDIA_TYPES.IMAGE | MEDIA_TYPES.VIDEO | MEDIA_TYPES.OTHER;

interface MediaLibraryProps {
  medias: Media[];
  user: User;
  userPersonalGroup: UserGroup;
  fetchMediaForUser: () => void;
  /** The assistant is there: tiles can be mentioned to it. */
  canMention: boolean;
}

const badgeOf = (media: Media) => {
  if (media.mediaTypes === MEDIA_TYPES.VIDEO) return <OndemandVideoIcon />;
  if (media.mediaTypes === MEDIA_TYPES.OTHER) return <DescriptionIcon />;
  return <ImageIcon />;
};

/** The media's link: on MMU's file server, or the external URL. */
const mediaLink = (media: Media) =>
  media.path ? hostedFileUrl(media) : `${media.url}`;

/** Dragged along with the link: the manifest form makes a canvas of it. */
const dragDataOf = (media: Media) =>
  media.mediaTypes === MEDIA_TYPES.IMAGE ||
  media.mediaTypes === MEDIA_TYPES.VIDEO
    ? { [MEDIA_DRAG_TYPE]: JSON.stringify(draggedMediaOf(media)) }
    : undefined;

const isOther = (media: Media) =>
  media.mediaTypes !== MEDIA_TYPES.IMAGE &&
  media.mediaTypes !== MEDIA_TYPES.VIDEO;

const matchesFilter = (media: Media, filter: MediaFilter) =>
  filter === 'all'
    ? true
    : filter === MEDIA_TYPES.OTHER
      ? isOther(media)
      : media.mediaTypes === filter;

/**
 * The Media panel of the side bar: the user's media, to add, find and use,
 * on every page.
 */
export const MediaLibrary = ({
  medias,
  user,
  userPersonalGroup,
  fetchMediaForUser,
  canMention,
}: MediaLibraryProps) => {
  const { t } = useTranslation();
  // Moved to a window of its own: the clipboard needs the focused window.
  const panelWindow = usePanelWindow();
  const [{ sort, view }, updatePrefs] = useLibraryPrefs(MEDIA_PANEL);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [shown, setShown] = useState(LIBRARY_CHUNK);
  const [linkOpen, setLinkOpen] = useState(false);
  const [preview, setPreview] = useState<{
    media: Media;
    anchor: HTMLElement;
  } | null>(null);

  // Fresh list each time the Library is mounted (it was opened).
  useEffect(() => {
    fetchMediaForUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the panel is first shown
  }, []);

  useEffect(() => setShown(LIBRARY_CHUNK), [search, filter, sort]);

  const matching = useMemo(
    () => medias.filter((media) => matchesSearch(media.title, search)),
    [medias, search],
  );
  const countOf = (type: MediaFilter) =>
    matching.filter((media) => matchesFilter(media, type)).length;

  const visible = useMemo(
    () =>
      sortLibraryItems(
        matching.filter((media) => matchesFilter(media, filter)),
        sort,
      ),
    [matching, filter, sort],
  );

  const {
    uploadFiles,
    isUploading,
    openFilePicker,
    openFolderPicker,
    fileInputProps,
    folderInputProps,
  } = useUploadMedias({
    userId: user.id,
    userPersonalGroup,
    onUploaded: fetchMediaForUser,
  });

  const copy = async (text: string, success: string) => {
    try {
      await panelWindow.navigator.clipboard.writeText(text);
      toast.success(success);
    } catch {
      toast.error(t('pathNotCopiedToClipboard'));
    }
  };

  const copyLink = (media: Media) =>
    void copy(mediaLink(media), t('pathCopiedToClipboard'));

  const openPreview = (media: Media, event: MouseEvent<HTMLElement>) => {
    // Web pages and images open in a window over the page; the rest
    // (videos, files) in a new tab.
    if (isHTMLMediaFile(media) || media.mediaTypes === MEDIA_TYPES.IMAGE) {
      setPreview({ media, anchor: event.currentTarget });
      return;
    }
    panelWindow.open(mediaLink(media), '_blank', 'noopener,noreferrer');
  };

  const actionsOf = (media: Media): LibraryAction[] => [
    {
      key: 'copy',
      label: t('library.copyLink'),
      icon: <LinkIcon fontSize="small" />,
      onClick: () => copyLink(media),
    },
    {
      key: 'preview',
      label: t('library.preview'),
      icon: <VisibilityOutlinedIcon fontSize="small" />,
      onClick: (event) => openPreview(media, event),
    },
    {
      key: 'annotate',
      label: t('library.useInAnnotation'),
      icon: <EditNoteIcon fontSize="small" />,
      onClick: () =>
        void copy(mediaLink(media), t('library.copiedForAnnotation')),
    },
    ...(canMention
      ? [
          {
            key: 'mention',
            label: t('library.mention'),
            icon: <AlternateEmailIcon fontSize="small" />,
            onClick: () => {
              const [candidate] = libraryCandidates({ medias: [media] });
              if (candidate) mentionToAssistant(candidate);
            },
          },
        ]
      : []),
  ];

  const typeLabel = (media: Media) =>
    media.mediaTypes === MEDIA_TYPES.IMAGE
      ? t('library.image')
      : media.mediaTypes === MEDIA_TYPES.VIDEO
        ? t('library.video')
        : t('library.other');

  const page = visible.slice(0, shown);
  let content;
  if (medias.length === 0)
    content = (
      <MediaEmptyState
        dense
        onUpload={isUploading ? undefined : openFilePicker}
      />
    );
  else if (visible.length === 0)
    content = (
      <MediaEmptyState
        dense
        filtered
        onClearFilters={() => {
          setSearch('');
          setFilter('all');
        }}
      />
    );
  else if (view === 'grid')
    content = (
      <LibraryGrid>
        {page.map((media) => (
          <LibraryTile
            key={media.id}
            thumbnail={thumbnailOf(media)}
            title={media.title}
            badge={badgeOf(media)}
            actions={actionsOf(media)}
            link={mediaLink(media)}
            dragData={dragDataOf(media)}
            onCopy={() => copyLink(media)}
            onPreview={(event) => openPreview(media, event)}
          />
        ))}
      </LibraryGrid>
    );
  else
    content = (
      <Box>
        {page.map((media) => (
          <LibraryRow
            key={media.id}
            thumbnail={thumbnailOf(media)}
            title={media.title}
            type={typeLabel(media)}
            date={formatLibraryDate(media.updated_at)}
            actions={actionsOf(media)}
            link={mediaLink(media)}
            dragData={dragDataOf(media)}
            onCopy={() => copyLink(media)}
            onPreview={(event) => openPreview(media, event)}
          />
        ))}
      </Box>
    );

  const previewLink = preview
    ? isHTMLMediaFile(preview.media)
      ? `${mediaLink(preview.media)}?mode=panel`
      : mediaLink(preview.media)
    : '';

  return (
    <Box
      data-testid="media-library"
      sx={{
        height: '100%',
        minHeight: 0,
        bgcolor: 'background.paper',
        '& > [data-testid="media-drop-zone"]': { height: '100%' },
      }}
    >
      <MediaDropZone onFilesDropped={uploadFiles}>
        <Stack sx={{ height: '100%', minHeight: 0 }}>
          <Stack spacing={1} sx={{ px: 1.5, pt: 1.25, pb: 1 }}>
            <LibrarySearch
              placeholder={t('library.searchMedia')}
              value={search}
              onChange={setSearch}
            />
            <LibraryFilterChips<MediaFilter>
              value={filter}
              onChange={setFilter}
              options={[
                {
                  value: 'all',
                  label: t('library.all'),
                  count: countOf('all'),
                },
                {
                  value: MEDIA_TYPES.IMAGE,
                  label: t('library.images'),
                  count: countOf(MEDIA_TYPES.IMAGE),
                },
                {
                  value: MEDIA_TYPES.VIDEO,
                  label: t('library.videos'),
                  count: countOf(MEDIA_TYPES.VIDEO),
                },
                {
                  value: MEDIA_TYPES.OTHER,
                  label: t('library.others'),
                  count: countOf(MEDIA_TYPES.OTHER),
                },
              ]}
            />
            <LibraryToolbar
              sort={sort}
              onSortChange={(next) => updatePrefs({ sort: next })}
              view={view}
              onViewChange={(next) => updatePrefs({ view: next })}
              addOptions={[
                {
                  key: 'files',
                  label: t('library.uploadFiles'),
                  icon: <UploadFileIcon fontSize="small" />,
                  onClick: openFilePicker,
                  disabled: isUploading,
                },
                {
                  key: 'folder',
                  label: t('library.uploadFolder'),
                  icon: <DriveFolderUploadIcon fontSize="small" />,
                  onClick: openFolderPicker,
                  disabled: isUploading,
                },
                {
                  key: 'url',
                  label: t('library.addFromUrl'),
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
          <Box
            sx={{
              m: 1,
              mt: 0.5,
              p: 0.5,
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
            try {
              await createMediaLink({
                url: link,
                idCreator: user.id,
                user_group: userPersonalGroup,
              });
              fetchMediaForUser();
            } catch (error) {
              console.error('Error adding the media link: %s', error);
              toastError(t, {
                what: t('mediaLinkFailed'),
                error,
                inputKept: true,
              });
              throw error;
            }
          }}
          modalCreateMediaIsOpen={linkOpen}
        />
        {preview && (
          <DraggableResizablePopover
            open
            onClose={() => setPreview(null)}
            anchorEl={preview.anchor}
            title={preview.media.title || t('preview')}
            leftShiftPx={600}
            minSize={{ width: 320, height: 200 }}
            initialSize={{ width: 520, height: 360 }}
          >
            {isHTMLMediaFile(preview.media) ? (
              <iframe
                src={previewLink}
                allow="clipboard-write"
                style={{ width: '100%', height: '100%', border: 'none' }}
                title={preview.media.title}
              />
            ) : (
              <Box
                component="img"
                src={previewLink}
                alt={preview.media.title}
                sx={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            )}
          </DraggableResizablePopover>
        )}
      </MediaDropZone>
    </Box>
  );
};
