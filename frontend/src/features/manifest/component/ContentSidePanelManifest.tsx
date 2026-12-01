import {
  Box,
  Button,
  Grid,
  ImageList,
  ImageListItem,
  ImageListItemBar,
  styled,
  Tooltip,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Manifest } from '../types/types.ts';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import { UserGroup } from '../../user-group/types/types.ts';
import { User } from '../../auth/types/types.ts';
import AddLinkIcon from '@mui/icons-material/AddLink';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import { DrawerLinkManifest } from './DrawerLinkManifest.tsx';
import { useTranslation } from 'react-i18next';
import { useFetchThumbnails } from '../customHooks/useFetchManifestThumbnails.ts';
import { isValidUrl } from '../../../utils/utils.ts';
import placeholder from '../../../assets/Placeholder.svg';
import { useLinkManifest } from '../hooks/useLinkManifest.ts';
import { useItemsPerPage } from '../../../utils/customHooks/useItemsPerPage.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';
import { isIiifManifest, manifestLabel } from '../utils/iiifManifest.ts';

const CustomButton = styled(Button)({
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  textAlign: 'center',
  opacity: 0,
  transition: 'opacity 0.3s ease',
});

const StyledImageListItem = styled(ImageListItem)({
  position: 'relative',
  '&:hover .overlayButton': {
    opacity: 1,
  },
});

interface PopUpManifestProps {
  manifests: Manifest[];
  userPersonalGroup: UserGroup;
  user: User;
  fetchManifestForUser: () => void;
}

export const ContentSidePanelManifest = ({
  manifests,
  userPersonalGroup,
  user,
  fetchManifestForUser,
}: PopUpManifestProps) => {
  const [modalLinkManifestIsOpen, setModalLinkManifestIsOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const { mutateAsync, isPending } = useLinkManifest();
  const [manifestFilter, setManifestFilter] = useState<string | null>(null);

  const { t } = useTranslation();
  const itemsPerPage = useItemsPerPage(2);

  const isInFilter = (manifest: Manifest) => {
    if (manifestFilter) {
      return manifest.title.includes(manifestFilter);
    } else {
      return true;
    }
  };

  const filteredManifests = useMemo(() => {
    const filtered = manifests.filter((m) => isInFilter(m));

    filtered.sort((a, b) => {
      const tA = a.updated_at?.valueOf() ?? 0;
      const tB = b.updated_at?.valueOf() ?? 0;
      return tB - tA;
    });
    return filtered;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the filter function is recreated on every render; it only depends on the listed values
  }, [manifests, manifestFilter]);

  // Pages follow the filtered list, not every manifest.
  const totalPages = Math.ceil(filteredManifests.length / itemsPerPage);

  // A new search starts on the first page.
  useEffect(() => {
    setCurrentPage(1);
  }, [manifestFilter]);

  // Never stay on a page past the end (fewer manifests, larger window).
  useEffect(() => {
    if (currentPage > Math.max(totalPages, 1)) {
      setCurrentPage(Math.max(totalPages, 1));
    }
  }, [currentPage, totalPages]);

  const currentPageData = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredManifests.slice(start, start + itemsPerPage);
  }, [currentPage, itemsPerPage, filteredManifests]);

  const { thumbnailUrls, fetchThumbnails } =
    useFetchThumbnails(currentPageData);

  const getManifestURL = (manifest: Manifest) => {
    if (manifest.hash) {
      // Hosted on MMU
      return hostedFileUrl(manifest);
    } else {
      // Linked to MMU
      return manifest.path;
    }
  };

  const handleCopyToClipBoard = async (manifest: Manifest) => {
    const manifestURL = getManifestURL(manifest);

    try {
      await navigator.clipboard.writeText(manifestURL);
      toast.success(t('pathCopiedToClipboard'));
    } catch (error) {
      toast.error(t('pathNotCopiedToClipboard'));
    }
  };

  const handleLinkManifest = useCallback(
    async (path: string) => {
      try {
        const response = await fetch(path);
        if (!response.ok) {
          throw new Error(`HTTP error: ${response.status}`);
        }

        const manifest = await response.json();

        // IIIF Presentation 2 or 3.
        if (!isIiifManifest(manifest)) {
          throw new Error('Invalid IIIF manifest structure');
        }

        await mutateAsync({
          url: path,
          rights: ITEM_RIGHTS.ADMIN,
          idCreator: user.id,
          user_group: userPersonalGroup!,
          path: path,
          title: manifestLabel(manifest) ?? t('newManifest'),
        });

        fetchManifestForUser();
        setModalLinkManifestIsOpen(!modalLinkManifestIsOpen);
        toast.success(t('manifestCreated'));
        return;
      } catch (error) {
        toast.error(t('manifestLinkingFailed'));
        return;
      }
    },
    [
      fetchManifestForUser,
      modalLinkManifestIsOpen,
      user.id,
      userPersonalGroup,
      mutateAsync,
      t,
    ],
  );

  useEffect(() => {
    fetchThumbnails();
  }, [fetchThumbnails]);
  return (
    <>
      <Grid
        container
        spacing={1}
        sx={{ alignItems: 'center', padding: '20px', width: '400px' }}
      >
        <Grid>
          <SearchBar label={t('search')} setFilter={setManifestFilter} />
        </Grid>
        <Grid>
          <Tooltip
            title={t('linkManifest')}
            slotProps={{ popper: { sx: { zIndex: 9999 } } }}
          >
            <Button
              variant="contained"
              onClick={() =>
                setModalLinkManifestIsOpen(!modalLinkManifestIsOpen)
              }
            >
              <AddLinkIcon />
            </Button>
          </Tooltip>
        </Grid>
      </Grid>
      {currentPageData.length > 0 ? (
        <Grid
          sx={{
            height: '100%',
          }}
        >
          <ImageList
            sx={{
              padding: 1,
              width: 400,
            }}
            cols={2}
            rowHeight={200}
          >
            {currentPageData.map((manifest, index) => (
              <>
                <StyledImageListItem key={manifest.id}>
                  <Box
                    component="img"
                    src={
                      isValidUrl(thumbnailUrls[index])
                        ? `${thumbnailUrls[index]}?w=248&fit=crop&auto=format&dpr=2 2x`
                        : placeholder
                    }
                    alt={manifest.title}
                    loading="lazy"
                    sx={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      '@media(min-resolution: 2dppx)': {
                        width: '100%',
                        height: '100%',
                      },
                    }}
                  />
                  <ImageListItemBar
                    title={manifest.title}
                    sx={{
                      position: 'absolute',
                      bottom: 0,
                      color: 'white',
                    }}
                  />
                  <CustomButton
                    className="overlayButton"
                    disableRipple
                    onClick={() => handleCopyToClipBoard(manifest!)}
                  >
                    {t('copyPathToClipboard')}
                  </CustomButton>
                </StyledImageListItem>
              </>
            ))}
          </ImageList>
        </Grid>
      ) : (
        <Grid
          container
          sx={{
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: 400,
            padding: 1,
            width: 400,
            minHeight: 400,
          }}
        >
          <Typography>{t('noMatchingManifestFilter')}</Typography>
        </Grid>
      )}
      <Grid sx={{ margin: 1 }}>
        <PaginationControls
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
        />
      </Grid>
      <Grid>
        <DrawerLinkManifest
          modalCreateManifestIsOpen={modalLinkManifestIsOpen}
          toggleModalManifestCreation={() =>
            setModalLinkManifestIsOpen(!modalLinkManifestIsOpen)
          }
          linkingManifest={handleLinkManifest}
          isPending={isPending}
        />
      </Grid>
    </>
  );
};
