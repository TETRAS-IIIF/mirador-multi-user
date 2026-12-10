import { Box, Button, Grid, IconButton, styled, Tooltip } from '@mui/material';
import {
  ChangeEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LinkUserGroup, UserGroup } from '../../user-group/types/types.ts';
import { User } from '../../auth/types/types.ts';
import { Manifest, ManifestCanvases } from '../types/types.ts';
import { uploadManifest } from '../api/uploadManifest.ts';
import { registerManifestCreation } from '../../library/libraryBridge.ts';
import MMUCard from '../../../components/elements/MMUCard.tsx';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import { ModalButton } from '../../../components/elements/ModalButton.tsx';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
import { errorStatus } from '../../../utils/errorMessage.ts';
import ModeEditIcon from '@mui/icons-material/ModeEdit';
import CreateIcon from '@mui/icons-material/Create';
import { ManifestCreationWizard } from './ManifestCreationWizard.tsx';
import { ManifestsEmptyState } from '../../../components/elements/ListEmptyStates.tsx';
import { Media } from '../../media/types/types.ts';
import SpeedDialTooltipOpen from '../../../components/elements/SpeedDial.tsx';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import AddLinkIcon from '@mui/icons-material/AddLink';
import { DrawerLinkManifest } from './DrawerLinkManifest.tsx';
import { createManifest } from '../api/createManifest.ts';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import { updateManifest } from '../api/updateManifest.ts';
import { deleteManifest } from '../api/deleteManifest.ts';
import { lookingForUserGroups } from '../../user-group/api/lookingForUserGroups.ts';
import { ProjectGroup } from '../../projects/types/types.ts';
import { grantAccessToManifest } from '../api/grantAccessToManifest.ts';
import { getAllManifestGroups } from '../api/getAllManifestGroups.ts';
import { ListItem } from '../../../components/types.ts';
import { updateAccessToManifest } from '../api/updateAccessToManifest.ts';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  currentAppRoute,
  manifestPath,
  pathOfMenu,
} from '../../../routes/appPaths.ts';
import { MENU_ELEMENT } from '../../../utils/utils.ts';
import { SortItemSelector } from '../../../components/elements/sortItemSelector.tsx';
import { readLinkedManifest } from '../utils/readLinkedManifest.ts';
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { removeManifestFromList } from '../api/removeManifestFromList.ts';
import {
  TITLE,
  UPDATED_AT,
  useCurrentPageData,
} from '../../../utils/customHooks/filterHook.ts';
import { removeManifestToGroup } from '../api/removeManifestToGroup.ts';
import { useAdminSettings } from '../../../utils/customHooks/useAdminSettings.ts';
import {
  getSettingValue,
  isFileSizeOverLimit,
  SettingKeys,
} from '../../../utils/utils.ts';
import { useLinkManifest } from '../hooks/useLinkManifest.ts';
import {
  ITEM_RIGHTS,
  OBJECT_ORIGIN,
  OBJECT_TYPES,
  USER_GROUP_TYPES,
} from '../../../utils/mmu_types.ts';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { isAssistantEnabled } from '../../assistant/api.ts';
import {
  openAssistantDock,
  getManifestForm,
  registerManifestPage,
  setManifestForm,
} from '../../assistant/manifestFormBridge.ts';
import {
  type CreationProposal,
  type EditSuggestions,
  type ManifestDiff,
  takeManifestProposal,
  toCreationProposal,
  toEditSuggestions,
} from '../../assistant/manifestProposal.ts';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';
import { toastManifestSaveError } from '../validation/toastManifestSaveError.tsx';
import { previewManifestCreation } from '../validation/manifestValidation.ts';
import { MetadataTable } from '../../metadata/components/MetadataTable.tsx';
import TableChartIcon from '@mui/icons-material/TableChart';

const VisuallyHiddenInput = styled('input')({
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  height: 1,
  overflow: 'hidden',
  position: 'absolute',
  bottom: 0,
  left: 0,
  whiteSpace: 'nowrap',
  width: 1,
});

interface IAllManifests {
  user: User;
  fetchManifestForUser: () => void;
  manifests: Manifest[];
  /** The user's media, offered by the creation wizard. */
  medias?: Media[];
  fetchMediaForUser?: () => void;
  /** Where the wizard's uploads go. */
  userPersonalGroup?: UserGroup;
}

/** Address of a hosted manifest in the viewer ("Open in Mirador"). */
const viewerUrlOf = (manifest: { hash?: string; path: string }) =>
  manifest.hash
    ? `${window.location.origin}/manifest/${manifest.hash}/${manifest.path}`
    : `${window.location.origin}/manifest/${encodeURI(manifest.path)}`;

export const AllManifests = ({
  manifests,
  fetchManifestForUser,
  user,
  medias,
  fetchMediaForUser,
  userPersonalGroup,
}: IAllManifests) => {
  const [createManifestIsOpen, setCreateManifestIsOpen] = useState(false);
  // The media library's "Create manifest from selection" gives the media.
  const [creationMedias, setCreationMedias] = useState<{
    key: number;
    medias: Media[];
  } | null>(null);
  // The open edit modal is in the URL: /app/manifests/:manifestId.
  const location = useLocation();
  const navigate = useNavigate();
  const openModalManifestId =
    currentAppRoute(location.pathname).manifestId ?? null;
  const setOpenModalManifestId = useCallback(
    (manifestId: number | null, options?: { replace?: boolean }) =>
      navigate(
        manifestId === null
          ? pathOfMenu(MENU_ELEMENT.MANIFEST)
          : manifestPath(manifestId),
        options,
      ),
    [navigate],
  );
  const [modalLinkManifestIsOpen, setModalLinkManifestIsOpen] = useState(false);
  const [manifestFilter, setManifestFilter] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  // Metadata of the listed manifests in a table instead of cards.
  const [tableView, setTableView] = useState(false);
  const [userGroupSearch, setUserGroupSearch] = useState<LinkUserGroup[]>([]);
  const [userToAdd, setUserToAdd] = useState<LinkUserGroup | null>(null);
  const [groupList, setGroupList] = useState<ProjectGroup[]>([]);
  const [sortField, setSortField] = useState<keyof Manifest>(UPDATED_AT);
  const [sortOrder, setSortOrder] = useState('asc');
  const { mutateAsync, isPending } = useLinkManifest();
  const { data: settings } = useAdminSettings();
  const [MAX_UPLOAD_SIZE] = useState<number | undefined>(
    Number(getSettingValue(SettingKeys.MAX_UPLOAD_SIZE, settings)),
  );

  const { t } = useTranslation();
  const assistantEnabled = isAssistantEnabled();
  // What the assistant proposed for the creation form (it works in the dock).
  const [creationProposal, setCreationProposal] = useState<CreationProposal>();
  // Assistant working on the edit modal of one manifest, and its suggestions.
  const [assistantEditId, setAssistantEditId] = useState<number | null>(null);
  const [editSuggestions, setEditSuggestions] = useState<EditSuggestions>();
  // Bumped when the assistant saved the manifest being edited: the edit
  // form is rebuilt with the saved values.
  const [editFormVersion, setEditFormVersion] = useState(0);
  const handleAssistantSaved = (mmuManifestId: number) => {
    fetchManifestForUser();
    if (mmuManifestId === assistantEditId) {
      setEditSuggestions(undefined);
      setEditFormVersion((version) => version + 1);
    }
  };
  // Latest version, for the callbacks given to the dock.
  const handleAssistantSavedRef = useRef(handleAssistantSaved);
  handleAssistantSavedRef.current = handleAssistantSaved;
  const onAssistantSaved = (mmuManifestId: number) =>
    handleAssistantSavedRef.current(mmuManifestId);
  /** The dock stops working on a form that closed. */
  const closeAssistantForm = (page: 'manifest-create' | 'manifest-edit') => {
    if (getManifestForm()?.page === page) setManifestForm(null);
  };

  const itemsPerPage = 10;

  const toggleSortOrder = () => {
    setSortOrder((prevOrder) => (prevOrder === 'asc' ? 'desc' : 'asc'));
  };

  const { currentPageData, totalPages } = useCurrentPageData({
    currentPage,
    sortField,
    sortOrder,
    items: manifests,
    itemsPerPage,
    filter: manifestFilter,
  });

  // Every manifest the list shows, in its order: to find the page of the one
  // in the URL.
  const { currentPageData: listedManifests } = useCurrentPageData({
    currentPage: 1,
    sortField,
    sortOrder,
    items: manifests,
    itemsPerPage: Number.MAX_SAFE_INTEGER,
    filter: manifestFilter,
  });

  // A manifest URL shows the page where its card is, or tells it is gone.
  useEffect(() => {
    if (openModalManifestId === null || manifests.length === 0) return;
    if (!manifests.some(({ id }) => id === openModalManifestId)) {
      toast.error(t('manifestNotAvailable'));
      setOpenModalManifestId(null, { replace: true });
      return;
    }
    const index = listedManifests.findIndex(
      ({ id }) => id === openModalManifestId,
    );
    if (index >= 0) setCurrentPage(Math.floor(index / itemsPerPage) + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the URL or the list changes, not on sorting
  }, [openModalManifestId, manifests]);

  const handleCreateManifest = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      if (event.target.files) {
        if (isFileSizeOverLimit(event.target.files[0], MAX_UPLOAD_SIZE!)) {
          toast.error(
            t('fileTooLarge', {
              maxSize: MAX_UPLOAD_SIZE,
            }),
          );
        } else {
          try {
            await uploadManifest({
              idCreator: user.id,
              file: event.target.files[0],
            });
          } catch (error) {
            toastManifestSaveError(error, t, t('manifestUploadFailed'));
            return;
          }
          fetchManifestForUser();
          setCreateManifestIsOpen(false);
        }
      }
    },
    [fetchManifestForUser, MAX_UPLOAD_SIZE, t, user.id],
  );

  const HandleOpenModal = useCallback(
    (manifestId: number) => {
      setOpenModalManifestId(
        openModalManifestId === manifestId ? null : manifestId,
      );
    },
    [setOpenModalManifestId, openModalManifestId],
  );

  const HandleCreateManifestIsOpen = () => {
    setCreationMedias(null);
    setCreateManifestIsOpen(!createManifestIsOpen);
    closeAssistantForm('manifest-create');
  };

  /** The creation form, with the assistant (in the dock) working on it. */
  const openCreationWithAssistant = (proposal?: ManifestDiff) => {
    setCreationMedias(null);
    setCreateManifestIsOpen(true);
    if (proposal) setCreationProposal(toCreationProposal(proposal));
    setManifestForm({
      page: 'manifest-create',
      onProposal: (diff) => setCreationProposal(toCreationProposal(diff)),
      onSaved: onAssistantSaved,
      initialProposal: proposal ?? null,
    });
    openAssistantDock();
  };

  /**
   * The assistant, docked on every page, works on the edit modal that is
   * open: no separate "Edit with the assistant" button.
   */
  const attachEditForm = (manifestId: number) => {
    setAssistantEditId(manifestId);
    setEditSuggestions(undefined);
    setManifestForm({
      page: 'manifest-edit',
      mmuManifestId: manifestId,
      title: manifests.find((m) => m.id === manifestId)?.title,
      onProposal: (diff) => setEditSuggestions(toEditSuggestions(diff)),
      onSaved: onAssistantSaved,
    });
  };

  // The Library's "Create a manifest" opens the creation form here.
  useEffect(
    () =>
      registerManifestCreation((selected) => {
        setCreationMedias(
          selected?.length ? { key: Date.now(), medias: selected } : null,
        );
        setCreateManifestIsOpen(true);
      }),
    [],
  );

  // The dock's "Review and create" opens the creation form here.
  const openCreationRef = useRef(openCreationWithAssistant);
  openCreationRef.current = openCreationWithAssistant;
  useEffect(() => {
    if (!assistantEnabled) return;
    const unregister = registerManifestPage({
      openCreation: (diff) => openCreationRef.current(diff),
    });
    return () => {
      unregister();
      // Leaving the page: no form left for the dock.
      setManifestForm(null);
    };
  }, [assistantEnabled]);

  // A proposal handed over by a project's assistant ("Review and create").
  useEffect(() => {
    if (!assistantEnabled) return;
    const diff = takeManifestProposal();
    if (!diff) return;
    openCreationWithAssistant(diff);
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount only
  }, []);

  // The edit assistant belongs to the open modal.
  useEffect(() => {
    if (assistantEditId !== null && openModalManifestId !== assistantEditId) {
      setAssistantEditId(null);
      setEditSuggestions(undefined);
      closeAssistantForm('manifest-edit');
    }
  }, [openModalManifestId, assistantEditId]);

  // An edit modal that opens gets the assistant (after the effect above
  // cleared the previous one).
  useEffect(() => {
    if (!assistantEnabled || openModalManifestId === null) return;
    if (openModalManifestId !== assistantEditId) {
      attachEditForm(openModalManifestId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when another modal opens; attachEditForm only sets state
  }, [openModalManifestId, assistantEnabled]);

  const actions = [
    {
      icon: (<CreateIcon />) as ReactNode,
      name: t('actionsDial.create'),
      onClick: HandleCreateManifestIsOpen,
    },
    {
      icon: (<UploadFileIcon />) as ReactNode,
      name: t('actionsDial.upload'),
      onClick: () => {
        document.getElementById('hiddenFileInput')?.click();
      },
    },
    {
      icon: (<AddLinkIcon />) as ReactNode,
      name: t('actionsDial.link'),
      onClick: () => setModalLinkManifestIsOpen(!modalLinkManifestIsOpen),
    },
    ...(assistantEnabled
      ? [
          {
            icon: (<AutoAwesomeIcon />) as ReactNode,
            name: t('assistant.createWithAssistant'),
            onClick: () => openCreationWithAssistant(),
          },
        ]
      : []),
  ];

  useEffect(() => {
    fetchManifestForUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, []);

  const HandleCopyToClipBoard = async (path: string) => {
    await navigator.clipboard.writeText(path);
    toast.success(t('pathCopiedToClipboard'));
  };

  /**
   * Links an external manifest. Throws on failure, after telling the user
   * what went wrong: the drawer stays open with the address.
   */
  const handleLinkManifest = useCallback(
    async (path: string): Promise<void> => {
      let label: string | undefined;
      try {
        ({ label } = await readLinkedManifest(path));
      } catch (error) {
        // Unreachable, not public (CORS) or not a IIIF manifest.
        console.error('Error reading the linked manifest:', error);
        toast.error(t('manifestLinkUnreadable'), { duration: 10_000 });
        throw error;
      }

      try {
        await mutateAsync({
          url: path,
          rights: ITEM_RIGHTS.ADMIN,
          idCreator: user.id,
          path,
          title: label ?? 'new manifest',
        });
      } catch (error) {
        console.error('Error linking manifest:', error);
        toastError(t, {
          what: t('manifestCreationFailed'),
          error,
          inputKept: true,
        });
        throw error;
      }

      toast.success(t('manifestCreated'));
      fetchManifestForUser();
    },
    [fetchManifestForUser, mutateAsync, t, user.id],
  );

  /** Creates the manifest; throws on failure so the wizard keeps all. */
  const handleSubmitManifestCreationForm = async (
    manifestThumbnail: string,
    manifestTitle: string,
    manifestCanvases: ManifestCanvases[],
  ) => {
    const created = await createManifest({
      manifestMedias: manifestCanvases,
      title: manifestTitle,
      idCreator: user.id,
      manifestThumbnail: manifestThumbnail,
    });
    fetchManifestForUser();
    setCreateManifestIsOpen(false);
    setCreationProposal(undefined);
    closeAssistantForm('manifest-create');
    const manifest: { hash?: string; path?: string } | undefined =
      created?.manifest ?? created;
    toast.success(
      (shown) => (
        <span>
          {t('manifestWizard.created')}
          {manifest?.path && (
            <Button
              size="small"
              sx={{ ml: 1 }}
              onClick={() => {
                window.open(
                  viewerUrlOf({ hash: manifest.hash, path: manifest.path! }),
                  '_blank',
                );
                toast.dismiss(shown.id);
              }}
            >
              {t('manifestWizard.openInViewer')}
            </Button>
          )}
        </span>
      ),
      { duration: 10_000 },
    );
  };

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

  // Rejects when the save fails: the edit dialog stays open and says so.
  const handleUpdateManifest = async (manifestToUpdate: Manifest) => {
    if (manifestToUpdate.origin === OBJECT_ORIGIN.LINK) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { json, rights, personalOwnerGroupId, ...manifestDto } =
        manifestToUpdate;
      await updateManifest(manifestDto);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { rights, personalOwnerGroupId, ...manifestDto } = manifestToUpdate;
      await updateManifest(manifestDto);
    }
    fetchManifestForUser();
  };
  const handleDeleteManifest = async (manifestId: number) => {
    await deleteManifest(manifestId);
    setOpenModalManifestId(null, { replace: true });
    fetchManifestForUser();
  };

  const handleGrantAccess = async (manifestId: number) => {
    if (userToAdd == null) {
      toast.error(t('selectItemToast'));
      return;
    }
    const linkUserGroupToAdd = userGroupSearch.find(
      (linkUserGroup) => linkUserGroup.user_group.id === userToAdd.id,
    );
    try {
      await grantAccessToManifest({
        manifestId: manifestId,
        userGroupId: linkUserGroupToAdd!.user_group.id,
      });
    } catch (error) {
      // The user or group stays selected in the search field.
      toastError(t, {
        what: t('accessAddFailed', {
          name: linkUserGroupToAdd?.user_group.title,
        }),
        error,
        inputKept: true,
      });
    }
  };

  const getOptionLabel = (option: UserGroup): string => {
    return option.title;
  };

  const getGroupByOption = (option: UserGroup): string => {
    if (option.type === USER_GROUP_TYPES.MULTI_USER) {
      return 'Groups';
    } else {
      return 'Users';
    }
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

  const handleChangeRights = async (
    group: ListItem,
    eventValue: string,
    manifestId: number,
  ) => {
    try {
      await updateAccessToManifest(
        manifestId,
        group.id,
        eventValue as ITEM_RIGHTS,
      );
    } catch (error) {
      console.error(error);
      toastError(t, {
        // 403 here: the other member has higher rights than the user.
        what:
          errorStatus(error) === 403
            ? t('not_allowed_to_modify_rights')
            : t('rightsChangeFailed', { name: group.title }),
        error,
      });
      return false;
    }
  };

  const handleRemoveManifestFromList: (
    manifestId: number,
    share: string | undefined,
  ) => Promise<void> = async (manifestId, share) => {
    if (share) {
      toast.error(t('share-manifest-error-message'));
      return;
    } else {
      try {
        await removeManifestFromList(manifestId);
      } catch (error) {
        console.error(error);
        toastError(t, {
          what: t('removeFromListFailed'),
          error,
          retry: () => handleRemoveManifestFromList(manifestId, share),
        });
        return;
      }
      toast.success(t('removedManifestFromList'));
      fetchManifestForUser();
    }
  };

  const handleRemoveAccess = async (manifestId: number, groupId: number) => {
    try {
      await removeManifestToGroup(manifestId, groupId);
    } catch (error) {
      console.error(error);
      toastError(t, { what: t('accessRemoveFailed'), error });
    }
  };

  const handleManifestFilter = (filter: string | null) => {
    setManifestFilter(filter);
    setCurrentPage(1);
  };

  // The search bar keeps its own text: a new key empties it.
  const [searchKey, setSearchKey] = useState(0);
  const clearManifestFilter = () => {
    handleManifestFilter(null);
    setSearchKey((key) => key + 1);
  };

  return (
    <>
      <Box sx={{ flexGrow: 1, padding: 2 }}>
        <Grid
          container
          spacing={1}
          wrap="nowrap"
          sx={{ flexDirection: 'column', paddingTop: 0 }}
        >
          <Grid
            container
            direction="row-reverse"
            sx={{
              alignItems: 'center',
              position: 'sticky',
              top: 0,
              zIndex: 1000,
              backgroundColor: '#dcdcdc',
              paddingBottom: '10px',
              paddingTop: 0,
            }}
          >
            {!createManifestIsOpen && (
              <Grid
                container
                spacing={2}
                sx={{ justifyContent: 'flex-end', alignItems: 'center' }}
              >
                <Grid>
                  <SearchBar
                    key={searchKey}
                    label={t('filterManifest')}
                    setFilter={handleManifestFilter}
                  />
                </Grid>
                {manifests.length > 0 && !tableView && (
                  <Grid>
                    <Tooltip
                      describeChild
                      title={t('metadataTable.openTooltip')}
                    >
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
                  <SortItemSelector<Manifest>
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
            )}
            <Grid container spacing={2}>
              {!createManifestIsOpen && (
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
                    assistantControl="manifest-add"
                  />
                </Grid>
              )}
              <Grid>
                <VisuallyHiddenInput
                  id="hiddenFileInput"
                  type="file"
                  onChange={handleCreateManifest}
                />
              </Grid>
            </Grid>
          </Grid>
          {!manifests.length && !createManifestIsOpen && (
            <Grid container sx={{ justifyContent: 'center' }}>
              <ManifestsEmptyState
                onCreate={HandleCreateManifestIsOpen}
                onLink={() => setModalLinkManifestIsOpen(true)}
              />
            </Grid>
          )}
          {/* Kept while the filter shows nothing: its unsaved edits stay. */}
          {!createManifestIsOpen && manifests.length > 0 && tableView && (
            <Grid sx={{ marginBottom: '70px' }}>
              <MetadataTable
                items={listedManifests}
                objectType={OBJECT_TYPES.MANIFEST}
                userId={user.id}
                onClose={() => setTableView(false)}
              />
            </Grid>
          )}
          {!createManifestIsOpen &&
            manifests.length > 0 &&
            (currentPageData.length > 0 ? (
              !tableView && (
                <Grid
                  container
                  spacing={1}
                  wrap="nowrap"
                  sx={{ flexDirection: 'column', marginBottom: '70px' }}
                >
                  {currentPageData.map((manifest: Manifest) => (
                    <Grid key={manifest.id}>
                      <MMUCard
                        ownerId={manifest.idCreator}
                        objectTypes={OBJECT_TYPES.MANIFEST}
                        AddAccessListItemFunction={handleGrantAccess}
                        DefaultButton={
                          <Grid
                            container
                            spacing={1}
                            sx={{ flexDirection: 'row' }}
                            wrap="nowrap"
                          >
                            <Grid>
                              <ModalButton
                                tooltipButton={t('tooltipButtonCopy')}
                                onClickFunction={
                                  manifest.hash
                                    ? () =>
                                        HandleCopyToClipBoard(
                                          hostedFileUrl(manifest),
                                        )
                                    : () => HandleCopyToClipBoard(manifest.path)
                                }
                                disabled={false}
                                icon={<ContentCopyIcon />}
                              />
                            </Grid>
                            <Grid>
                              <ModalButton
                                tooltipButton={t('OpenInMirador')}
                                onClickFunction={() =>
                                  window.open(viewerUrlOf(manifest), '_blank')
                                }
                                disabled={false}
                                icon={<OpenInNewIcon />}
                              />
                            </Grid>
                          </Grid>
                        }
                        EditorButton={
                          <ModalButton
                            tooltipButton={t('tooltipButtonEdit')}
                            onClickFunction={() => HandleOpenModal(manifest.id)}
                            icon={<ModeEditIcon />}
                            disabled={false}
                          />
                        }
                        HandleOpenModal={() => HandleOpenModal(manifest.id)}
                        // Every edit modal gets the assistant: it opens in the
                        // page column from the start. Moved there once open, it
                        // would sit inside the page MUI has just aria-hidden.
                        besideAssistant={assistantEnabled}
                        editFormKey={
                          assistantEditId === manifest.id
                            ? editFormVersion
                            : undefined
                        }
                        assistantSuggestions={
                          assistantEditId === manifest.id
                            ? editSuggestions
                            : undefined
                        }
                        deleteItem={handleDeleteManifest}
                        description={manifest.description}
                        getAccessToItem={getAllManifestGroups}
                        getGroupByOption={getGroupByOption}
                        getOptionLabel={getOptionLabel}
                        handleSelectorChange={handleChangeRights}
                        handleRemoveFromList={() =>
                          handleRemoveManifestFromList(
                            manifest.id,
                            manifest.share ? manifest.share : undefined,
                          )
                        }
                        id={manifest.id}
                        item={manifest}
                        itemLabel={manifest.title}
                        listOfItem={listOfGroup}
                        metadata={manifest.metadata}
                        openModal={openModalManifestId === manifest.id}
                        rights={manifest.rights!}
                        searchBarLabel={t('searchUsersOrGroups')}
                        searchModalEditItem={handleLookingForUserGroups}
                        setItemList={setGroupList}
                        setItemToAdd={setUserToAdd}
                        updateItem={handleUpdateManifest}
                        removeAccessListItemFunction={handleRemoveAccess}
                      />
                    </Grid>
                  ))}
                </Grid>
              )
            ) : (
              <Grid
                container
                sx={{ justifyContent: 'center', alignItems: 'center' }}
              >
                <ManifestsEmptyState
                  filtered
                  onClearFilters={clearManifestFilter}
                />
              </Grid>
            ))}
          {createManifestIsOpen && (
            <Grid
              container
              spacing={2}
              sx={{
                flexDirection: 'column',
                marginBottom: '70px',
                width: '100%',
              }}
            >
              <Box sx={{ flexGrow: 1, padding: 2 }}>
                <Grid container wrap="nowrap" spacing={2}>
                  <Grid size="grow" sx={{ minWidth: 0 }}>
                    <ManifestCreationWizard
                      key={creationMedias?.key}
                      initialMedias={creationMedias?.medias}
                      handleSubmit={handleSubmitManifestCreationForm}
                      t={t}
                      proposal={creationProposal}
                      medias={medias}
                      fetchMediaForUser={fetchMediaForUser}
                      userId={user.id}
                      userPersonalGroup={userPersonalGroup}
                      onCancel={HandleCreateManifestIsOpen}
                      previewCreation={previewManifestCreation}
                    />
                  </Grid>
                </Grid>
              </Box>
            </Grid>
          )}
          <Grid>
            <DrawerLinkManifest
              linkingManifest={handleLinkManifest}
              modalCreateManifestIsOpen={modalLinkManifestIsOpen}
              toggleModalManifestCreation={() =>
                setModalLinkManifestIsOpen(!modalLinkManifestIsOpen)
              }
              isPending={isPending}
            />
          </Grid>
          {/* The table pages through the whole list itself. */}
          {!createManifestIsOpen && !tableView && (
            <PaginationControls
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          )}
        </Grid>
      </Box>
    </>
  );
};
