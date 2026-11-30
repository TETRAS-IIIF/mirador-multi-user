import { Button, Grid, ImageList, Tab, Tabs, Tooltip, Typography, } from '@mui/material';
import { SyntheticEvent, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Media } from '../types/types.ts';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DriveFolderUploadIcon from '@mui/icons-material/DriveFolderUpload';
import AddLinkIcon from '@mui/icons-material/AddLink';
import { createMediaLink } from '../api/createMediaWithLink.ts';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import { a11yProps } from '../../../components/elements/SideBar/allyProps.tsx';
import { useTranslation } from 'react-i18next';
import { useCurrentPageData } from '../../../utils/customHooks/filterHook.ts';
import { MediaImageBox } from './MediaImageBox.tsx';
import { DrawerLinkMedia } from './DrawerLinkMedia.tsx';
import { UserGroup } from '../../user-group/types/types.ts';
import { VisuallyHiddenInput } from './VisuallyHiddenInput.tsx';
import { User } from '../../auth/types/types.ts';
import { caddyUrl } from '../../../utils/utils.ts';
import { useItemsPerPage } from '../../../utils/customHooks/useItemsPerPage.ts';
import { MEDIA_TYPES, MEDIA_TYPES_TABS } from '../../../utils/mmu_types.ts';
import { useUploadMedias } from '../hooks/useUploadMedias.tsx';
import { MediaDropZone } from './MediaDropZone.tsx';

interface PopUpMediaProps {
  medias: Media[];
  userPersonalGroup: UserGroup;
  user: User;
  fetchMediaForUser: () => void;
  open: boolean;
}

export const ContentSidePanelMedia = ({
  medias,
  userPersonalGroup,
  user,
  fetchMediaForUser,
  open,
}: PopUpMediaProps) => {
  const [modalLinkMediaIsOpen, setModalLinkMediaIsOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [mediaTabShown, setMediaTabShown] = useState(MEDIA_TYPES_TABS.ALL);
  const [mediaFilter, setMediaFilter] = useState<string | null>(null);
  const [sortField] = useState<keyof Media>('title');
  const [sortOrder] = useState('asc');
  const itemsPerPage = useItemsPerPage(2);
  const { t } = useTranslation();
  const handleCopyToClipBoard = async (path: string) => {
    try {
      await navigator.clipboard.writeText(path);
      toast.success(t('pathCopiedToClipboard'));
    } catch (error) {
      toast.error(t('pathNotCopiedToClipboard'));
    }
  };

  useEffect(() => {
    fetchMediaForUser();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, [open]);

  useEffect(() => {
    setCurrentPage(1);
  }, [mediaTabShown, mediaFilter]);

  const filterByMediaType = (medias: Media[]) => {
    switch (mediaTabShown) {
      case MEDIA_TYPES_TABS.VIDEO:
        return medias.filter((media) => media.mediaTypes === MEDIA_TYPES.VIDEO);
      case MEDIA_TYPES_TABS.IMAGE:
        return medias.filter((media) => media.mediaTypes === MEDIA_TYPES.IMAGE);
      case MEDIA_TYPES_TABS.OTHER:
        return medias.filter((media) => media.mediaTypes === MEDIA_TYPES.OTHER);
      default:
        return medias;
    }
  };

  const { currentPageData, totalPages } = useCurrentPageData({
    currentPage,
    sortField,
    sortOrder,
    items: medias,
    itemsPerPage,
    filter: mediaFilter,
    customSortFunction: filterByMediaType,
  });

  const handleChangeTab = (_event: SyntheticEvent, newValue: number) => {
    setMediaTabShown(newValue);
    setCurrentPage(1);
  };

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

  const createMediaWithLink = async (link: string) => {
    try {
      await createMediaLink({
        url: link,
        idCreator: user.id,
        user_group: userPersonalGroup,
      });
      fetchMediaForUser();
    } catch (error) {
      console.error('Error fetching the image:', error);
    }
  };

  let mediaContent;

  if (medias.length === 0) {
    mediaContent = (
      <Grid container sx={{ justifyContent: 'center' }}>
        <Typography variant="h6" component="h2">
          {t('noMediaYet')}
        </Typography>
      </Grid>
    );
  } else if (currentPageData.length > 0) {
    mediaContent = (
      <ImageList
        sx={{
          minWidth: 400,
          padding: 1,
          width: 400,
        }}
        cols={2}
        rowHeight={200}
      >
        {currentPageData.map((media) => (
          <MediaImageBox
            key={media.id}
            media={media}
            caddyUrl={caddyUrl}
            handleCopyToClipBoard={handleCopyToClipBoard}
          />
        ))}
      </ImageList>
    );
  } else {
    mediaContent = (
      <Grid container sx={{ justifyContent: 'center', alignItems: 'center' }}>
        <Typography variant="h6" component="h2">
          {t('noMatchingMediaFilter')}
        </Typography>
      </Grid>
    );
  }
  return (
    <>
      <Grid
        container
        spacing={2}
        sx={{
          alignItems: 'center',
          flexDirection: 'row',
          padding: '5px',
          width: '400px',
        }}
      >
        <Grid>
          <SearchBar label={t('search')} setFilter={setMediaFilter} />
        </Grid>
        <Grid>
          <Grid container sx={{ flexDirection: 'column' }} spacing={1}>
            <Grid>
              <Tooltip
                title={t('actionsDial.upload')}
                placement="left"
                slotProps={{ popper: { sx: { zIndex: 9999 } } }}
              >
                <span>
                  <Button
                    onClick={openFilePicker}
                    variant="contained"
                    disabled={isUploading}
                  >
                    <UploadFileIcon />
                  </Button>
                </span>
              </Tooltip>
            </Grid>
            <Grid>
              <Tooltip
                title={t('actionsDial.uploadFolder')}
                placement="left"
                slotProps={{ popper: { sx: { zIndex: 9999 } } }}
              >
                <span>
                  <Button
                    onClick={openFolderPicker}
                    variant="contained"
                    disabled={isUploading}
                  >
                    <DriveFolderUploadIcon />
                  </Button>
                </span>
              </Tooltip>
            </Grid>
            <Grid>
              <Tooltip
                title={t('actionsDial.link')}
                placement="left"
                slotProps={{ popper: { sx: { zIndex: 9999 } } }}
              >
                <Button
                  variant="contained"
                  onClick={() => setModalLinkMediaIsOpen(!modalLinkMediaIsOpen)}
                >
                  <AddLinkIcon />
                </Button>
              </Tooltip>
            </Grid>
          </Grid>
        </Grid>
      </Grid>
      <Tabs value={mediaTabShown} onChange={handleChangeTab} aria-label="tabs">
        <Tab label={t('All')} {...a11yProps(0)} />
        <Tab label={t('Videos')} {...a11yProps(1)} />
        <Tab label={t('Images')} {...a11yProps(2)} />
        <Tab label={t('other')} {...a11yProps(3)} />
      </Tabs>
      <MediaDropZone onFilesDropped={uploadFiles}>
        <Grid sx={{ height: '100%' }}>{mediaContent}</Grid>
        <Grid sx={{ margin: 1 }}>
          <PaginationControls
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </Grid>
      </MediaDropZone>
      <Grid>
        <VisuallyHiddenInput {...fileInputProps} />
        <VisuallyHiddenInput {...folderInputProps} />
      </Grid>
      <Grid>
        <DrawerLinkMedia
          isPending={false}
          toggleModalMediaCreation={() =>
            setModalLinkMediaIsOpen(!modalLinkMediaIsOpen)
          }
          CreateMediaWithLink={createMediaWithLink}
          modalCreateMediaIsOpen={modalLinkMediaIsOpen}
        />
      </Grid>
    </>
  );
};
