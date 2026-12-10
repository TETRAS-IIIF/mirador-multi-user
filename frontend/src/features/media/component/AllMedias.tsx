import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Grid,
  IconButton,
  Tab,
  Tabs,
  Tooltip,
} from '@mui/material';
import {
  Dispatch,
  ReactNode,
  SetStateAction,
  SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { User } from '../../auth/types/types.ts';
import { LinkUserGroup, UserGroup } from '../../user-group/types/types.ts';
import { Media } from '../types/types.ts';
import toast from 'react-hot-toast';
import { deleteMedia } from '../api/deleteMedia.ts';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import { MediaEmptyState } from '../../../components/elements/ListEmptyStates.tsx';
import { lookingForUserGroups } from '../../user-group/api/lookingForUserGroups.ts';
import { addMediaToGroup } from '../api/AddMediaToGroup.ts';
import { ListItem } from '../../../components/types.ts';
import { ProjectGroup } from '../../projects/types/types.ts';
import { removeAccessToMedia } from '../api/removeAccessToMedia.ts';
import { updateAccessToMedia } from '../api/updateAccessToMedia.ts';
import SpeedDialTooltipOpen from '../../../components/elements/SpeedDial.tsx';
import AddLinkIcon from '@mui/icons-material/AddLink';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DriveFolderUploadIcon from '@mui/icons-material/DriveFolderUpload';
import { DrawerLinkMedia } from './DrawerLinkMedia.tsx';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import { a11yProps } from '../../../components/elements/SideBar/allyProps.tsx';
import { MediaCard } from './MediaCard.tsx';
import { useTranslation } from 'react-i18next';
import { SortItemSelector } from '../../../components/elements/sortItemSelector.tsx';
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import { removeMediaFromList } from '../api/removeManifestFromList.ts';
import { MediaFooter } from '../../../../customAssets/MediaFooter.tsx';
import {
  sortItem,
  TITLE,
  UPDATED_AT,
  useCurrentPageData,
} from '../../../utils/customHooks/filterHook.ts';
import { useCreateMediaLink } from '../hooks/useCreateMediaLink.ts';
import { getAccessToMedia } from '../api/getAccessToMedia.ts';
import { VisuallyHiddenInput } from './VisuallyHiddenInput.tsx';
import {
  ITEM_RIGHTS,
  MEDIA_TYPES,
  MEDIA_TYPES_TABS,
  USER_GROUP_TYPES,
} from '../../../utils/mmu_types.ts';
import { OBJECT_TYPES } from '../../../utils/mmu_types.ts';
import { MetadataTable } from '../../metadata/components/MetadataTable.tsx';
import TableChartIcon from '@mui/icons-material/TableChart';
import { reuploadMedia } from '../api/reuploadMedia.ts';
import { updateMedia } from '../api/updateMedia.ts';
import { useUploadMedias } from '../hooks/useUploadMedias.tsx';
import { MediaDropZone } from './MediaDropZone.tsx';
import { mediaThumbnailUrl } from '../../../utils/mediaUrls.ts';
import {
  MediaBulkDeleteDialog,
  MediaBulkShareDialog,
  MediaBulkTagDialog,
  MediaBulkToolbar,
} from './MediaBulkActions.tsx';
import {
  deleteMediaForGood,
  MediaActionError,
  setMediaTags,
  shareMediaWithGroup,
} from '../api/bulkMedia.ts';
import { BulkResult, runWithLimit, withTag } from '../utils/bulkMedia.ts';
import { canBeOnCanvas } from '../../manifest/utils/mediaToCanvas.ts';
import { requestManifestCreation } from '../../library/libraryBridge.ts';

type BulkDialog = 'tag' | 'share' | 'delete' | null;

interface IAllMediasProps {
  user: User;
  userPersonalGroup: UserGroup;
  medias: Media[];
  fetchMediaForUser: () => void;
  setMedias: Dispatch<SetStateAction<Media[]>>;
}

export const AllMedias = ({
  user,
  userPersonalGroup,
  medias,
  fetchMediaForUser,
  setMedias,
}: IAllMediasProps) => {
  // Metadata of the listed media in a table instead of cards.
  const [tableView, setTableView] = useState(false);
  const [openModalMediaId, setOpenModalMediaId] = useState<number | null>(null);
  const [userGroupsSearch, setUserGroupSearch] = useState<LinkUserGroup[]>([]);
  const [userToAdd, setUserToAdd] = useState<LinkUserGroup | null>(null);
  const [groupList, setGroupList] = useState<ProjectGroup[]>([]);
  const [mediaFilter, setMediaFilter] = useState<string | null>(null);
  const [modalLinkMediaIsOpen, setModalLinkMediaIsOpen] = useState(false);
  const [mediaTabShown, setMediaTabShown] = useState(MEDIA_TYPES_TABS.ALL);
  const [sortField, setSortField] = useState<keyof Media>(UPDATED_AT);
  const [sortOrder, setSortOrder] = useState('desc');
  const { mutateAsync, isPending } = useCreateMediaLink();
  const [thumbRefreshKey, setThumbRefreshKey] = useState(0);

  const { t } = useTranslation();

  useEffect(() => {
    fetchMediaForUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, []);

  const handleChangeTab = (_event: SyntheticEvent, newValue: number) => {
    setMediaTabShown(newValue);
    setCurrentPage(1);
  };

  const toggleSortOrder = () => {
    setSortOrder((prevOrder) => (prevOrder === 'asc' ? 'desc' : 'asc'));
  };
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const customFilterFunction = useCallback(
    (items: Media[]) => {
      return items.filter((media) => {
        if (mediaTabShown === MEDIA_TYPES_TABS.VIDEO) {
          return media.mediaTypes === MEDIA_TYPES.VIDEO;
        } else if (mediaTabShown === MEDIA_TYPES_TABS.IMAGE) {
          return media.mediaTypes === MEDIA_TYPES.IMAGE;
        } else if (mediaTabShown === MEDIA_TYPES_TABS.OTHER) {
          return media.mediaTypes === MEDIA_TYPES.OTHER;
        }
        return true;
      });
    },
    [mediaTabShown],
  );

  const { currentPageData, totalPages, allPagesData } = useCurrentPageData({
    currentPage,
    sortField,
    sortOrder,
    items: medias,
    itemsPerPage,
    filter: mediaFilter,
    customFilterFunction,
  });

  const {
    uploadFiles,
    openFilePicker,
    openFolderPicker,
    fileInputProps,
    folderInputProps,
  } = useUploadMedias({
    userId: user.id,
    userPersonalGroup,
    onUploaded: fetchMediaForUser,
  });

  const HandleCopyToClipBoard = async (path: string) => {
    await navigator.clipboard.writeText(path);
    toast.success(t('successCopy'));
  };

  const HandleOpenModal = useCallback(
    (mediaId: number) => {
      setOpenModalMediaId(openModalMediaId === mediaId ? null : mediaId);
    },
    [setOpenModalMediaId, openModalMediaId],
  );

  const HandleDeleteMedia = useCallback(
    async (mediaId: number) => {
      await deleteMedia(mediaId);
      const updatedListOfMedias = medias.filter(function (media) {
        return media.id != mediaId;
      });
      setMedias(updatedListOfMedias);
    },
    [medias, setMedias],
  );

  const HandleUpdateMedia = useCallback(
    async (mediaToUpdate: Media) => {
      await updateMedia(mediaToUpdate);
      const updatedListOfMedias = medias.filter(function (media) {
        return media.id != mediaToUpdate.id;
      });
      updatedListOfMedias.push(mediaToUpdate);
      setMedias(updatedListOfMedias);
      fetchMediaForUser();
    },
    [fetchMediaForUser, medias, setMedias],
  );

  const handleGrantAccess = async (mediaId: number) => {
    if (userToAdd == null) {
      toast.error(t('toastSelectItem'));
    }
    const linkUserGroupToAdd = userGroupsSearch.find(
      (linkUserGroup) => linkUserGroup.user_group.id === userToAdd!.id,
    );
    await addMediaToGroup(mediaId, linkUserGroupToAdd!.user_group.id);
  };

  const getOptionLabel = (option: UserGroup): string => {
    return option.title;
  };
  const listOfGroup: ListItem[] = useMemo(() => {
    return groupList.map((projectGroup) => ({
      id: projectGroup.user_group.id,
      title: projectGroup.user_group.title,
      rights: projectGroup.rights,
      type: projectGroup.user_group.type,
      personalOwnerGroupId: projectGroup.user_group.ownerId,
    }));
  }, [groupList]);

  const handleLookingForUserGroups = async (
    partialString: string,
  ): Promise<UserGroup[]> => {
    if (partialString.length > 0) {
      const linkUserGroups: LinkUserGroup[] =
        await lookingForUserGroups(partialString);
      const uniqueUserGroups: UserGroup[] = linkUserGroups
        .map((linkUserGroup) => linkUserGroup.user_group)
        .filter(
          (group, index, self) =>
            index === self.findIndex((g) => g.id === group.id),
        );
      setUserGroupSearch(linkUserGroups);
      return uniqueUserGroups;
    } else {
      setUserGroupSearch([]);
      return [];
    }
  };

  const handleRemoveAccessToMedia = async (
    mediaId: number,
    userGroupId: number,
  ) => {
    await removeAccessToMedia(mediaId, userGroupId);
    fetchMediaForUser();
  };
  const handleChangeRights = async (
    group: ListItem,
    eventValue: string,
    mediaId: number,
  ) => {
    const newRights = await updateAccessToMedia(
      mediaId,
      group.id,
      eventValue as ITEM_RIGHTS,
    );

    if (newRights.error) {
      toast.error(t('not_allowed_to_modify_rights'));
    }
  };

  const actions = [
    {
      icon: (<UploadFileIcon />) as ReactNode,
      name: t('actionsDial.upload'),
      onClick: openFilePicker,
    },
    {
      icon: (<DriveFolderUploadIcon />) as ReactNode,
      name: t('actionsDial.uploadFolder'),
      onClick: openFolderPicker,
    },
    {
      icon: (<AddLinkIcon />) as ReactNode,
      name: t('actionsDial.link'),
      onClick: () => {
        setModalLinkMediaIsOpen(!modalLinkMediaIsOpen);
      },
    },
  ];
  const createMediaWithLink = async (link: string) => {
    await mutateAsync(
      {
        url: link,
        idCreator: user.id,
        user_group: userPersonalGroup,
      },
      {
        onSuccess: (data) => {
          toast.success(t('media_created'));
          fetchMediaForUser();
          HandleOpenModal(data.id);
        },
        onError: (error) => {
          toast.error(`${t('media_creation_failed')} : ${t(error.message)}`);
        },
      },
    );
  };

  const getGroupByOption = (option: UserGroup): string => {
    if (option.type === USER_GROUP_TYPES.MULTI_USER) {
      return 'Groups';
    } else {
      return 'Users';
    }
  };

  const handleReplaceItem = async (
    file: File,
    itemId: number,
    itemName: string,
  ) => {
    try {
      const result = await reuploadMedia(file, itemId, itemName);

      if (!result.ok) {
        toast.error(t('unmatchingExtensionError'));
        return;
      }

      toast.success(t('mediaReplaced'));
      setThumbRefreshKey((k) => k + 1);
    } catch {
      toast.error(t('uploadFailed'));
    }
    return fetchMediaForUser();
  };

  const handleRemoveMediaFromList = async (
    mediaId: number,
    share: string | undefined,
  ) => {
    if (share) {
      return toast.error(t('share-media-error-message'));
    } else {
      await removeMediaFromList(mediaId);
      toast.success(t('removedMediaFromList'));
      return fetchMediaForUser();
    }
  };

  // Bulk actions: the selection survives paging, tabs and search.
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [failures, setFailures] = useState<Record<number, string>>({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDialog, setBulkDialog] = useState<BulkDialog>(null);

  // Media gone from the list (deleted, removed) leave the selection.
  useEffect(() => {
    const ids = new Set(medias.map((media) => media.id));
    setSelectedIds((prev) =>
      [...prev].every((id) => ids.has(id))
        ? prev
        : new Set([...prev].filter((id) => ids.has(id))),
    );
  }, [medias]);

  /** Selected media, in the order of the list (current sort). */
  const selectedMedias = useMemo(
    () =>
      (sortItem(sortField, medias, sortOrder) as Media[]).filter((media) =>
        selectedIds.has(media.id),
      ),
    [medias, selectedIds, sortField, sortOrder],
  );
  const pageAllSelected =
    currentPageData.length > 0 &&
    currentPageData.every((media: Media) => selectedIds.has(media.id));

  const toggleSelected = (mediaId: number) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(mediaId)) next.delete(mediaId);
      else next.add(mediaId);
      return next;
    });
  const selectPage = () =>
    setSelectedIds(
      (prev) =>
        new Set([...prev, ...currentPageData.map((media: Media) => media.id)]),
    );
  const clearSelection = () => {
    setSelectedIds(new Set());
    setFailures({});
  };

  const failureLabel = (error: unknown) => {
    const status = error instanceof MediaActionError ? error.status : 0;
    if (status === 401 || status === 403) return t('mediaBulk.errorForbidden');
    if (status === 404) return t('mediaBulk.errorNotFound');
    return t('mediaBulk.errorServer');
  };

  /**
   * Runs an action on every selected media (a few at a time), then reports:
   * a summary toast, and the reason next to each media that failed.
   */
  const runBulk = async (
    action: (media: Media) => Promise<unknown>,
    successKey: string,
  ): Promise<BulkResult<Media>[]> => {
    setBulkDialog(null);
    setBulkBusy(true);
    setFailures({});
    try {
      const results = await runWithLimit(selectedMedias, action);
      const failed = results.filter((result) => !result.ok);
      const done = results.length - failed.length;
      setFailures(
        Object.fromEntries(
          failed.map((result) => [
            result.item.id,
            failureLabel(!result.ok ? result.error : undefined),
          ]),
        ),
      );
      if (failed.length === 0) {
        toast.success(t(successKey, { count: done }));
      } else {
        toast.error(
          t('mediaBulk.partialFailure', {
            done,
            count: failed.length,
          }),
          { duration: 8000 },
        );
      }
      return results;
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkTag = async (tag: string) => {
    const tagsOf = new Map(
      selectedMedias.map((media) => [media.id, withTag(media.tags, tag)]),
    );
    const results = await runBulk(
      (media) => setMediaTags(media.id, tagsOf.get(media.id)!),
      'mediaBulk.tagDone',
    );
    const tagged = new Set(
      results.filter((result) => result.ok).map((result) => result.item.id),
    );
    setMedias((prev) =>
      prev.map((media) =>
        tagged.has(media.id) ? { ...media, tags: tagsOf.get(media.id) } : media,
      ),
    );
  };

  const handleBulkShare = async (group: UserGroup, rights: ITEM_RIGHTS) => {
    await runBulk(
      (media) => shareMediaWithGroup(media.id, group.id, rights),
      'mediaBulk.shareDone',
    );
  };

  const handleBulkDelete = async () => {
    const results = await runBulk(
      (media) => deleteMediaForGood(media.id),
      'mediaBulk.deleteDone',
    );
    const deleted = new Set(
      results.filter((result) => result.ok).map((result) => result.item.id),
    );
    if (deleted.size === 0) return;
    setMedias((prev) => prev.filter((media) => !deleted.has(media.id)));
    setSelectedIds(
      (prev) => new Set([...prev].filter((id) => !deleted.has(id))),
    );
  };

  const handleCreateManifest = () => {
    const canvasMedias = selectedMedias.filter(canBeOnCanvas);
    if (canvasMedias.length < selectedMedias.length) {
      toast(
        t('mediaBulk.someNotCanvas', {
          count: selectedMedias.length - canvasMedias.length,
        }),
      );
    }
    requestManifestCreation(canvasMedias);
  };

  const handleMediaFilter = (filter: string | null) => {
    setMediaFilter(filter);
    setCurrentPage(1);
  };

  // The search bar keeps its own text: a new key empties it.
  const [searchKey, setSearchKey] = useState(0);
  const clearMediaFilter = () => {
    handleMediaFilter(null);
    setSearchKey((key) => key + 1);
  };

  return (
    <Box sx={{ padding: 2 }}>
      <MediaDropZone onFilesDropped={uploadFiles}>
        <Grid
          container
          wrap="nowrap"
          sx={{ flexDirection: 'column' }}
          spacing={1}
        >
          <Grid
            container
            sx={{
              alignItems: 'center',
              justifyContent: 'space-between',
              position: 'sticky',
              top: 0,
              zIndex: 1000,
              backgroundColor: '#dcdcdc',
              paddingBottom: '10px',
            }}
          >
            <Grid>
              <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
                <Tabs
                  value={mediaTabShown}
                  onChange={handleChangeTab}
                  aria-label="basic tabs"
                >
                  <Tab label={t('All')} {...a11yProps(0)} />
                  <Tab label={t('Videos')} {...a11yProps(1)} />
                  <Tab label={t('Images')} {...a11yProps(2)} />
                  <Tab label={t('other')} {...a11yProps(3)} />
                </Tabs>
              </Box>
            </Grid>
            <Grid>
              <VisuallyHiddenInput {...fileInputProps} />
              <VisuallyHiddenInput {...folderInputProps} />
            </Grid>
            <Grid
              container
              spacing={2}
              sx={{
                alignItems: 'center',
                justifyContent: 'flex-end',
                width: 'auto',
                paddingTop: 1,
                paddingBottom: 1,
              }}
            >
              <Grid>
                <SearchBar
                  key={searchKey}
                  setFilter={handleMediaFilter}
                  label={t('filterMedia')}
                />
              </Grid>
              {medias.length > 0 && !tableView && (
                <Grid>
                  <Tooltip describeChild title={t('metadataTable.openTooltip')}>
                    <Button
                      startIcon={<TableChartIcon />}
                      onClick={() => setTableView(true)}
                    >
                      {t('metadataTable.open')}
                    </Button>
                  </Tooltip>
                </Grid>
              )}
              <Grid>
                <SortItemSelector<Media>
                  sortField={sortField}
                  setSortField={setSortField}
                  fields={[TITLE, UPDATED_AT]}
                />
              </Grid>
              <Grid>
                <Tooltip
                  title={t(sortOrder === 'asc' ? 'sortAsc' : 'sortDesc')}
                >
                  <IconButton onClick={toggleSortOrder}>
                    {sortOrder === 'asc' ? (
                      <ArrowDropUpIcon />
                    ) : (
                      <ArrowDropDownIcon />
                    )}
                  </IconButton>
                </Tooltip>
              </Grid>
            </Grid>
          </Grid>
          {!medias.length && (
            <Grid container sx={{ justifyContent: 'center' }}>
              <MediaEmptyState onUpload={openFilePicker} />
            </Grid>
          )}
          {/* The table has no per-row checkboxes: bulk actions are for cards. */}
          {medias.length > 0 && !tableView && (
            <Grid>
              <MediaBulkToolbar
                selectedCount={selectedIds.size}
                pageCount={currentPageData.length}
                pageAllSelected={pageAllSelected}
                canvasCount={selectedMedias.filter(canBeOnCanvas).length}
                busy={bulkBusy}
                onSelectPage={selectPage}
                onClear={clearSelection}
                onTag={() => setBulkDialog('tag')}
                onShare={() => setBulkDialog('share')}
                onDelete={() => setBulkDialog('delete')}
                onCreateManifest={handleCreateManifest}
              />
            </Grid>
          )}
          <MediaBulkTagDialog
            open={bulkDialog === 'tag'}
            count={selectedIds.size}
            onClose={() => setBulkDialog(null)}
            onConfirm={(tag) => void handleBulkTag(tag)}
          />
          <MediaBulkShareDialog
            open={bulkDialog === 'share'}
            count={selectedIds.size}
            onClose={() => setBulkDialog(null)}
            onConfirm={(group, rights) => void handleBulkShare(group, rights)}
          />
          <MediaBulkDeleteDialog
            open={bulkDialog === 'delete'}
            medias={selectedMedias}
            onClose={() => setBulkDialog(null)}
            onConfirm={() => void handleBulkDelete()}
          />
          <Grid
            container
            spacing={1}
            wrap="nowrap"
            sx={{ flexDirection: 'column', marginBottom: '70px' }}
          >
            <Grid
              container
              spacing={1}
              wrap="nowrap"
              sx={{ flexDirection: 'column' }}
            >
              {/* Kept while the filter shows nothing: its unsaved edits stay. */}
              {medias.length > 0 && tableView && (
                <MetadataTable
                  items={allPagesData}
                  objectType={OBJECT_TYPES.MEDIA}
                  userId={user.id}
                  onClose={() => setTableView(false)}
                />
              )}
              {medias.length > 0 &&
                (currentPageData.length > 0 ? (
                  !tableView &&
                  currentPageData.map((media: Media) => (
                    <Grid key={media.id}>
                      <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <Checkbox
                          checked={selectedIds.has(media.id)}
                          onChange={() => toggleSelected(media.id)}
                          disabled={bulkBusy}
                          slotProps={{
                            input: {
                              'aria-label': t('mediaBulk.selectMedia', {
                                title: media.title,
                              }),
                            },
                          }}
                        />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <MediaCard
                            media={{
                              ...media,
                              thumbnailUrl: media.thumbnailUrl
                                ? media.thumbnailUrl
                                : media.hash &&
                                    media.mediaTypes === MEDIA_TYPES.IMAGE
                                  ? mediaThumbnailUrl(media)
                                  : undefined,
                            }}
                            thumbnailRefreshKey={thumbRefreshKey}
                            ownerId={media.idCreator}
                            getAccessToMedia={getAccessToMedia}
                            getOptionLabel={getOptionLabel}
                            getGroupByOption={getGroupByOption}
                            HandleOpenModal={HandleOpenModal}
                            HandleDeleteMedia={HandleDeleteMedia}
                            handleGrantAccess={handleGrantAccess}
                            HandleCopyToClipBoard={HandleCopyToClipBoard}
                            handleReplaceItem={handleReplaceItem}
                            HandleUpdateMedia={HandleUpdateMedia}
                            handleChangeRights={handleChangeRights}
                            handleLookingForUserGroups={
                              handleLookingForUserGroups
                            }
                            handleRemoveAccessToMedia={
                              handleRemoveAccessToMedia
                            }
                            openModalMediaId={openModalMediaId}
                            listOfGroup={listOfGroup}
                            setGroupList={setGroupList}
                            setUserToAdd={setUserToAdd}
                            handleRemoveMediaFromList={
                              handleRemoveMediaFromList
                            }
                          />
                          {(media.tags?.length ?? 0) > 0 && (
                            <Box
                              sx={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: 0.5,
                                mt: 0.5,
                              }}
                              aria-label={t('mediaBulk.tags')}
                            >
                              {media.tags!.map((tag) => (
                                <Chip key={tag} size="small" label={tag} />
                              ))}
                            </Box>
                          )}
                          {failures[media.id] && (
                            <Alert severity="error" sx={{ mt: 0.5 }}>
                              {failures[media.id]}
                            </Alert>
                          )}
                        </Box>
                      </Box>
                    </Grid>
                  ))
                ) : (
                  <Grid
                    container
                    sx={{ justifyContent: 'center', alignItems: 'center' }}
                  >
                    <MediaEmptyState
                      filtered
                      onClearFilters={clearMediaFilter}
                    />
                  </Grid>
                ))}
            </Grid>
            {!tableView && (
              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
              />
            )}
          </Grid>
          <Grid>
            <DrawerLinkMedia
              isPending={isPending}
              toggleModalMediaCreation={() =>
                setModalLinkMediaIsOpen(!modalLinkMediaIsOpen)
              }
              CreateMediaWithLink={createMediaWithLink}
              modalCreateMediaIsOpen={modalLinkMediaIsOpen}
            />
          </Grid>
          <Grid
            sx={{
              position: 'fixed',
              right: '10px',
              bottom: '3px',
              zIndex: 999,
            }}
          >
            <SpeedDialTooltipOpen
              actions={actions}
              assistantControl="media-add"
            />
          </Grid>
        </Grid>
      </MediaDropZone>
      <Grid sx={{ width: '100%', height: '100%' }}>
        <MediaFooter />
      </Grid>
    </Box>
  );
};
