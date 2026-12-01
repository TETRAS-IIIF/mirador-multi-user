import { Grid, IconButton, styled, Tooltip, Typography } from '@mui/material';
import {
  ChangeEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { LinkUserGroup, UserGroup } from '../../user-group/types/types.ts';
import { User } from '../../auth/types/types.ts';
import { Manifest, ManifestCanvases } from '../types/types.ts';
import { uploadManifest } from '../api/uploadManifest.ts';
import MMUCard from '../../../components/elements/MMUCard.tsx';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import { ModalButton } from '../../../components/elements/ModalButton.tsx';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import toast from 'react-hot-toast';
import ModeEditIcon from '@mui/icons-material/ModeEdit';
import CreateIcon from '@mui/icons-material/Create';
import { ManifestCreationForm } from './ManifestCreationForm.tsx';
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
import { SortItemSelector } from '../../../components/elements/sortItemSelector.tsx';
import { IIIFResource, ManifestResource } from 'manifesto.js';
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
import { SidePanel } from '../../../components/elements/SidePanel/SidePanel.tsx';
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
import { ManifestAssistantPanel } from '../../assistant/components/ManifestAssistantPanel.tsx';
import {
  type CreationProposal,
  type EditSuggestions,
  type ManifestDiff,
  takeManifestProposal,
  toCreationProposal,
  toEditSuggestions,
} from '../../assistant/manifestProposal.ts';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';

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
  userPersonalGroup: UserGroup;
  user: User;
  fetchManifestForUser: () => void;
  manifests: Manifest[];
  medias: Media[];
  fetchMediaForUser: () => void;
}

export const AllManifests = ({
  manifests,
  fetchManifestForUser,
  userPersonalGroup,
  user,
  medias,
  fetchMediaForUser,
}: IAllManifests) => {
  const [createManifestIsOpen, setCreateManifestIsOpen] = useState(false);
  const [openModalManifestId, setOpenModalManifestId] = useState<number | null>(
    null,
  );
  const [modalLinkManifestIsOpen, setModalLinkManifestIsOpen] = useState(false);
  const [manifestFilter, setManifestFilter] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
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

  const { t, i18n } = useTranslation();
  const assistantEnabled = isAssistantEnabled();
  // Assistant next to the creation form, and what it proposed.
  const [creationAssistantOpen, setCreationAssistantOpen] = useState(false);
  const [creationProposal, setCreationProposal] = useState<CreationProposal>();
  const [handedOverProposal, setHandedOverProposal] =
    useState<ManifestDiff | null>(null);
  // Assistant in the edit modal of one manifest, and its suggestions.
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
          await uploadManifest({
            idCreator: user.id,
            file: event.target.files[0],
          });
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
    setCreateManifestIsOpen(!createManifestIsOpen);
    setCreationAssistantOpen(false);
  };

  const openCreationWithAssistant = () => {
    setCreateManifestIsOpen(true);
    setCreationAssistantOpen(true);
  };

  const openEditWithAssistant = (manifestId: number) => {
    setAssistantEditId(manifestId);
    setEditSuggestions(undefined);
    setOpenModalManifestId(manifestId);
  };

  // A proposal handed over by a project's assistant ("Review and create").
  useEffect(() => {
    if (!assistantEnabled) return;
    const diff = takeManifestProposal();
    if (!diff) return;
    setHandedOverProposal(diff);
    setCreationProposal(toCreationProposal(diff));
    openCreationWithAssistant();
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount only
  }, []);

  // The edit assistant belongs to the open modal.
  useEffect(() => {
    if (assistantEditId !== null && openModalManifestId !== assistantEditId) {
      setAssistantEditId(null);
      setEditSuggestions(undefined);
    }
  }, [openModalManifestId, assistantEditId]);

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
            onClick: openCreationWithAssistant,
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

  const handleLinkManifest = useCallback(
    async (path: string) => {
      try {
        const response = await fetch(path);
        if (!response.ok) {
          throw new Error(`HTTP error: ${response.status}`);
        }

        const manifest = await response.json();
        if (!manifest?.['@context'] || !manifest?.['@id']) {
          throw new Error('Invalid IIIF manifest structure');
        }
        const resource = new ManifestResource(manifest, {
          defaultLabel: 'mmu-default-label',
          locale: 'mmu-default-label',
          resource: manifest as unknown as IIIFResource,
          pessimisticAccessControl: false,
        });

        const manifestLabel = resource.getLabel()[0]._value as string;

        await mutateAsync({
          url: path,
          rights: ITEM_RIGHTS.ADMIN,
          idCreator: user.id,
          path,
          title: manifestLabel ? manifestLabel : 'new manifest',
        });

        toast.success(t('manifestCreated'));
        fetchManifestForUser();
        setModalLinkManifestIsOpen(!modalLinkManifestIsOpen);
      } catch (error) {
        console.error('Error linking manifest:', error);
        toast.error(t('manifestCreationFailed'));
      }
    },
    [fetchManifestForUser, modalLinkManifestIsOpen, mutateAsync, t, user.id],
  );

  const handleSubmitManifestCreationForm = async (
    manifestThumbnail: string,
    manifestTitle: string,
    manifestCanvases: ManifestCanvases[],
  ) => {
    try {
      for (const canvases of manifestCanvases) {
        if (canvases.media[0].value.length <= 0) {
          return toast.error(t('no_media_error'));
        }
      }
      await createManifest({
        manifestMedias: manifestCanvases,
        title: manifestTitle,
        idCreator: user.id,
        manifestThumbnail: manifestThumbnail,
      });
      fetchManifestForUser();
      setCreateManifestIsOpen(false);
      setCreationAssistantOpen(false);
      setCreationProposal(undefined);
      setHandedOverProposal(null);
    } catch (error) {
      toast.error('Error processing media: ' + error);
    }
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

  const handleUpdateManifest = async (manifestToUpdate: Manifest) => {
    try {
      if (manifestToUpdate.origin === OBJECT_ORIGIN.LINK) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { json, rights, personalOwnerGroupId, ...manifestDto } =
          manifestToUpdate;
        await updateManifest(manifestDto);
      } else {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { rights, personalOwnerGroupId, ...manifestDto } =
          manifestToUpdate;
        await updateManifest(manifestDto);
      }
      fetchManifestForUser();
    } catch (error) {
      console.error('Error updating Manifest', error);
    }
  };
  const handleDeleteManifest = async (manifestId: number) => {
    await deleteManifest(manifestId);
    setOpenModalManifestId(null);
    fetchManifestForUser();
  };

  const handleGrantAccess = async (manifestId: number) => {
    if (userToAdd == null) {
      toast.error('select an item in the list');
    }
    const linkUserGroupToAdd = userGroupSearch.find(
      (linkUserGroup) => linkUserGroup.user_group.id === userToAdd!.id,
    );
    await grantAccessToManifest({
      manifestId: manifestId,
      userGroupId: linkUserGroupToAdd!.user_group.id,
    });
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
    const newRights = await updateAccessToManifest(
      manifestId,
      group.id,
      eventValue as ITEM_RIGHTS,
    );
    if (newRights.error) {
      toast.error(t('not_allowed_to_modify_rights'));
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
      await removeManifestFromList(manifestId);
      toast.success(t('removedManifestFromList'));
      fetchManifestForUser();
    }
  };

  const handleRemoveAccess = async (manifestId: number, groupId: number) => {
    await removeManifestToGroup(manifestId, groupId);
  };

  const handleManifestFilter = (filter: string | null) => {
    setManifestFilter(filter);
    setCurrentPage(1);
  };

  return (
    <>
      <SidePanel
        medias={medias}
        manifests={manifests}
        userPersonalGroup={userPersonalGroup}
        user={user}
        fetchMediaForUser={fetchMediaForUser}
        fetchManifestForUser={fetchManifestForUser}
        display={!!openModalManifestId}
      >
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
                    label={t('filterManifest')}
                    setFilter={handleManifestFilter}
                  />
                </Grid>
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
              <Typography variant="h6" component="h2">
                {t('no_manifest_yet')}
              </Typography>
            </Grid>
          )}
          {!createManifestIsOpen &&
            manifests.length > 0 &&
            (currentPageData.length > 0 ? (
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
                          spacing={1} sx={{ flexDirection: 'row' }}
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
                          {assistantEnabled && (
                            <Grid>
                              <ModalButton
                                tooltipButton={t('assistant.editWithAssistant')}
                                onClickFunction={() =>
                                  openEditWithAssistant(manifest.id)
                                }
                                disabled={false}
                                icon={<AutoAwesomeIcon />}
                              />
                            </Grid>
                          )}
                          <Grid>
                            <ModalButton
                              tooltipButton={t('OpenInMirador')}
                              onClickFunction={
                                manifest.hash
                                  ? () =>
                                      window.open(
                                        `${window.location.origin}/manifest/${manifest.hash}/${manifest.path}`,
                                        '_blank',
                                      )
                                  : () =>
                                      window.open(
                                        `${window.location.origin}/manifest/${encodeURI(manifest.path)}`,
                                        '_blank',
                                      )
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
                      assistantPanel={
                        assistantEditId === manifest.id ? (
                          <ManifestAssistantPanel
                            page="manifest-edit"
                            mmuManifestId={manifest.id}
                            language={i18n.language}
                            layout="fill"
                            onProposal={(diff) =>
                              setEditSuggestions(toEditSuggestions(diff))
                            }
                            onClose={() => {
                              setAssistantEditId(null);
                              setEditSuggestions(undefined);
                            }}
                            onSaved={handleAssistantSaved}
                            userId={user.id}
                            medias={medias}
                            manifests={manifests}
                          />
                        ) : undefined
                      }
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
                      searchBarLabel={t('searchLabel')}
                      searchModalEditItem={handleLookingForUserGroups}
                      setItemList={setGroupList}
                      setItemToAdd={setUserToAdd}
                      updateItem={handleUpdateManifest}
                      removeAccessListItemFunction={handleRemoveAccess}
                    />
                  </Grid>
                ))}
              </Grid>
            ) : (
              <Grid container sx={{ justifyContent: 'center', alignItems: 'center' }}>
                <Typography variant="h6" component="h2">
                  {t('noMatchingManifestFilter')}
                </Typography>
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
              <SidePanel
                medias={medias}
                manifests={manifests}
                userPersonalGroup={userPersonalGroup}
                user={user}
                fetchMediaForUser={fetchMediaForUser}
                fetchManifestForUser={fetchManifestForUser}
                display={true}
              >
                <Grid container wrap="nowrap" spacing={2}>
                  <Grid size="grow" sx={{ minWidth: 0 }}>
                    <ManifestCreationForm
                      handleSubmit={handleSubmitManifestCreationForm}
                      t={t}
                      proposal={creationProposal}
                    />
                  </Grid>
                  {assistantEnabled && creationAssistantOpen && (
                    <ManifestAssistantPanel
                      page="manifest-create"
                      language={i18n.language}
                      initialProposal={handedOverProposal}
                      onProposal={(diff) =>
                        setCreationProposal(toCreationProposal(diff))
                      }
                      onClose={() => setCreationAssistantOpen(false)}
                      onSaved={handleAssistantSaved}
                      userId={user.id}
                      medias={medias}
                      manifests={manifests}
                    />
                  )}
                </Grid>
              </SidePanel>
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
          {!createManifestIsOpen && (
            <PaginationControls
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          )}
        </Grid>
      </SidePanel>
    </>
  );
};
