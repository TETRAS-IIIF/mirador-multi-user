import { Box, Grid, IconButton, Tooltip } from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Project, ProjectGroup, ProjectGroupUpdateDto, } from '../types/types.ts';
import IState from '../../mirador/interface/IState.ts';
import { User } from '../../auth/types/types.ts';
import { deleteProject } from '../api/Project/deleteProject.ts';
import { updateProject } from '../api/Project/updateProject.ts';
import { createProject } from '../api/Project/createProject.ts';
import { ProjectsEmptyState } from '../../../components/elements/ListEmptyStates.tsx';
import { FloatingActionButton } from '../../../components/elements/FloatingActionButton.tsx';
import { DrawerCreateProject } from './DrawerCreateProject.tsx';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import { getUserPersonalGroup } from '../api/group/getUserPersonalGroup.ts';
import { LinkUserGroup, UserGroup } from '../../user-group/types/types.ts';
import MMUCard from '../../../components/elements/MMUCard.tsx';
import { removeProjectToGroup } from '../../user-group/api/removeProjectToGroup.ts';
import { addProjectToGroup } from '../../user-group/api/addProjectToGroup.ts';
import { ListItem } from '../../../components/types.ts';
import { getGroupsAccessToProject } from '../api/group/getGroupsAccessToProject.ts';
import AddIcon from '@mui/icons-material/Add';
import { ModalButton } from '../../../components/elements/ModalButton.tsx';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { lookingForUserGroups } from '../../user-group/api/lookingForUserGroups.ts';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import { updateAccessToProject } from '../api/Project/UpdateAccessToProject.ts';
import SettingsIcon from '@mui/icons-material/Settings';
import { ITEM_RIGHTS, OBJECT_TYPES, USER_GROUP_TYPES, } from '../../../utils/mmu_types.ts';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
import { errorStatus } from '../../../utils/errorMessage.ts';
import { duplicateProject } from '../api/Project/duplicateProject.ts';
import { useTranslation } from 'react-i18next';
import { dublinCoreMetadata } from '../../../utils/dublinCoreMetadata.ts';
import { SortItemSelector } from '../../../components/elements/sortItemSelector.tsx';
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import { removeProjectFromList } from '../api/Project/removeProjectFromList.ts';
import { TITLE, UPDATED_AT, useCurrentPageData, } from '../../../utils/customHooks/filterHook.ts';
import { MMUModal } from '../../../components/elements/modal.tsx';
import { ModalProjectAlreadyOpenByUser } from './ModalProjectAlreadyOpenByUser.tsx';
import { useOpenProject } from '../hooks/useOpenProject.ts';
import { registerProjectCreation } from '../projectCreationBridge.ts';

interface AllProjectsProps {
  user: User;
  setSelectedProjectId: (id: number) => void;
  fetchProjects: () => void;
  selectedProjectId?: number;
  setUserProjects: (userProjects: Project[]) => void;
  userProjects: Project[];
  handleSetMiradorState: (state: IState | undefined) => void;
  fetchManifestForUser: () => void;
}

export const AllProjects = ({
  user,
  selectedProjectId,
  setSelectedProjectId,
  userProjects,
  handleSetMiradorState,
  fetchProjects,
  fetchManifestForUser,
}: AllProjectsProps) => {
  const [userPersonalGroup, setUserPersonalGroup] = useState<UserGroup>();
  const [openModalProjectId, setOpenModalProjectId] = useState<number | null>(
    null,
  );
  const [userToAdd, setUserToAdd] = useState<LinkUserGroup | null>(null);
  const [modalCreateProjectIsOpen, setModalCreateProjectIsOpen] =
    useState(false);
  const [groupList, setGroupList] = useState<ProjectGroup[]>([]);
  const [userGroupsSearch, setUserGroupSearch] = useState<LinkUserGroup[]>([]);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<keyof Project>(UPDATED_AT);
  const [sortOrder, setSortOrder] = useState('desc');

  const { t } = useTranslation();
  const itemsPerPage = 10;

  const toggleSortOrder = () => {
    setSortOrder((prevOrder) => (prevOrder === 'asc' ? 'desc' : 'asc'));
  };

  const { currentPageData, totalPages } = useCurrentPageData({
    currentPage,
    sortField,
    sortOrder,
    items: userProjects,
    itemsPerPage,
    filter: projectFilter,
  });

  // "New project" from the search box opens the creation form here.
  useEffect(
    () => registerProjectCreation(() => setModalCreateProjectIsOpen(true)),
    [],
  );

  const fetchUserPersonalGroup = async () => {
    const personalGroup = await getUserPersonalGroup(user.id);
    setUserPersonalGroup(personalGroup);
  };

  useEffect(() => {
    fetchProjects();
    fetchUserPersonalGroup();
    fetchManifestForUser();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, [openModalProjectId]);

  const deleteUserProject = async (projectId: number) => {
    await deleteProject(projectId);
    setOpenModalProjectId(null);
    fetchProjects();
  };

  const updateUserProject = async (projectUpdated: Project) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { rights, share, shared, ...projectToUpdate } = projectUpdated;
    let updatedProject: ProjectGroupUpdateDto;
    if (rights) {
      updatedProject = {
        project: { ...projectToUpdate },
        group: userPersonalGroup,
        rights: rights,
      };
    } else {
      updatedProject = {
        project: { ...projectToUpdate },
        group: userPersonalGroup,
      };
    }
    const updatedResponse = await updateProject({ ...updatedProject });
    fetchProjects();
    if (!updatedResponse) {
      // The edit dialog stays open and reports the failure.
      throw new Error(
        t('projectSavedFailed', {
          projectTitle: updatedProject.project.title,
        }),
      );
    }
    toast.success(
      <div style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
        {t('projectSaved', { projectTitle: updatedResponse.title })}
      </div>,
    );
  };

  const {
    openProject,
    openModalConfirmReopenProject,
    setOpenModalConfirmReopenProject,
    confirmForceOpen,
    cancelForceOpen,
  } = useOpenProject({
    setSelectedProjectId,
    handleSetMiradorState,
  });

  const toggleModalProjectCreation = useCallback(() => {
    setModalCreateProjectIsOpen(!modalCreateProjectIsOpen);
  }, [modalCreateProjectIsOpen, setModalCreateProjectIsOpen]);

  const HandleOpenModal = useCallback(
    (projectId: number) => {
      const newModalProjectId =
        openModalProjectId === projectId ? null : projectId;
      setOpenModalProjectId(newModalProjectId);
    },
    [setOpenModalProjectId, openModalProjectId],
  );

  const InitializeProject = useCallback(
    async (projectName: string) => {
      const response = await createProject({
        title: projectName,
        ownerId: user.id,
        userWorkspace: undefined,
        metadata: { ...dublinCoreMetadata },
      });
      HandleOpenModal(response.id);
      toggleModalProjectCreation();
    },
    [HandleOpenModal, toggleModalProjectCreation, user],
  );

  const handleAddUser = async (projectId: number) => {
    if (userToAdd == null) {
      toast.error(t('errorAddUser'));
      return;
    }
    const linkUserGroupToAdd = userGroupsSearch.find(
      (linkUserGroup) => linkUserGroup.user_group.id === userToAdd.id,
    );
    try {
      await addProjectToGroup({
        projectId: projectId,
        groupId: linkUserGroupToAdd!.user_group.id,
      });
    } catch (error) {
      console.error(error);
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

  const handleRemoveUser = async (
    projectId: number,
    userToRemoveId: number,
  ) => {
    try {
      await removeProjectToGroup({
        groupId: userToRemoveId,
        projectId: projectId,
      });
    } catch (error) {
      console.error(error);
      toastError(t, { what: t('accessRemoveFailed'), error });
    }
  };

  const getOptionLabel = (option: UserGroup): string => {
    return option.title;
  };

  const handleChangeRights = async (
    group: ListItem,
    eventValue: string,
    projectId: number,
  ) => {
    try {
      await updateAccessToProject(
        projectId,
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

  const listOfGroup: ListItem[] = useMemo(() => {
    return groupList.map((projectGroup) => ({
      id: projectGroup.user_group.id,
      title: projectGroup.user_group.title,
      rights: projectGroup.rights,
      type: projectGroup.user_group.type,
      personalOwnerGroupId: projectGroup.personalOwnerGroupId,
    }));
  }, [groupList]);

  const handleLookingForUserGroups = async (partialString: string) => {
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

  const getGroupByOption = (option: UserGroup): string => {
    if (option.type === USER_GROUP_TYPES.MULTI_USER) {
      return t('groups');
    } else {
      return t('users');
    }
  };

  const handleDuplicateProject = async (
    projectId: number,
    copyAnnotations?: boolean,
  ) => {
    await duplicateProject(projectId, copyAnnotations);
    setOpenModalProjectId(null);
  };

  const handleRemoveProjectFromList = async (
    projectId: number,
    share: string | undefined,
  ) => {
    if (share) {
      toast.error(t('share-project-error-message'));
      return;
    } else {
      try {
        await removeProjectFromList(projectId);
      } catch (error) {
        console.error(error);
        toastError(t, {
          what: t('removeFromListFailed'),
          error,
          retry: () => handleRemoveProjectFromList(projectId, share),
        });
        return;
      }
      toast.success(t('removedProjectFromList'));
      fetchProjects();
      return;
    }
  };

  const handleProjectFilter = (filter: string | null) => {
    setProjectFilter(filter);
    setCurrentPage(1);
  };

  // The search bar keeps its own text: a new key empties it.
  const [searchKey, setSearchKey] = useState(0);
  const clearProjectFilter = () => {
    handleProjectFilter(null);
    setSearchKey((key) => key + 1);
  };

  return (
    <>
      <Box sx={{ flexGrow: 1, padding: 2 }}>
        <Grid
          container
          wrap="nowrap"
          sx={{ justifyContent: 'center', flexDirection: 'column' }}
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
              paddingBottom: '18px',
            }}
          >
            {!selectedProjectId && (
              <Grid
                container
                spacing={2}
                sx={{ justifyContent: 'flex-end', alignItems: 'center' }}
              >
                <Grid>
                  <SearchBar
                    key={searchKey}
                    label={t('filterProjects')}
                    setFilter={handleProjectFilter}
                  />
                </Grid>
                <Grid>
                  <SortItemSelector<Project>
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
          </Grid>
          <Grid container spacing={1}>
            {!userProjects.length && (
              <Grid container sx={{ justifyContent: 'center' }} size={12}>
                <ProjectsEmptyState onCreate={toggleModalProjectCreation} />
              </Grid>
            )}
            {!selectedProjectId && userProjects && (
              <Grid
                container
                spacing={1}
                size={12}
                wrap="nowrap"
                sx={{ flexDirection: 'column', marginBottom: '70px' }}
              >
                {userProjects.length > 0 &&
                  (currentPageData.length > 0 ? (
                    currentPageData.map((projectUser) => (
                      <Grid key={projectUser.id}>
                        <MMUCard
                          fetchItems={fetchProjects}
                          ownerId={projectUser.ownerId}
                          duplicateItem={handleDuplicateProject}
                          objectTypes={OBJECT_TYPES.PROJECT}
                          thumbnailUrl={
                            projectUser.thumbnailUrl
                              ? projectUser.thumbnailUrl
                              : null
                          }
                          searchBarLabel={t('searchUsersOrGroups')}
                          description={projectUser.description}
                          HandleOpenModal={() =>
                            HandleOpenModal(projectUser.id)
                          }
                          openModal={openModalProjectId === projectUser.id}
                          DefaultButton={
                            <Box
                              component="span"
                              sx={{ display: 'inline-flex' }}
                              data-assistant-control={`open-project:${projectUser.id}`}
                            >
                              <ModalButton
                                tooltipButton={t('openProject')}
                                onClickFunction={() =>
                                  openProject(
                                    projectUser,
                                    projectUser.userWorkspace,
                                  )
                                }
                                disabled={false}
                                icon={<OpenInNewIcon />}
                              />
                            </Box>
                          }
                          EditorButton={
                            <ModalButton
                              tooltipButton={t('configuration')}
                              onClickFunction={() =>
                                HandleOpenModal(projectUser.id)
                              }
                              icon={<SettingsIcon />}
                              disabled={false}
                            />
                          }
                          id={projectUser.id}
                          rights={projectUser.rights!}
                          deleteItem={deleteUserProject}
                          getOptionLabel={getOptionLabel}
                          AddAccessListItemFunction={handleAddUser}
                          handleSelectorChange={handleChangeRights}
                          item={projectUser}
                          itemLabel={projectUser.title}
                          listOfItem={listOfGroup}
                          searchModalEditItem={handleLookingForUserGroups}
                          getAccessToItem={getGroupsAccessToProject}
                          setItemToAdd={setUserToAdd}
                          updateItem={updateUserProject}
                          removeAccessListItemFunction={handleRemoveUser}
                          setItemList={setGroupList}
                          metadata={projectUser.metadata}
                          getGroupByOption={getGroupByOption}
                          handleRemoveFromList={handleRemoveProjectFromList}
                        />
                      </Grid>
                    ))
                  ) : (
                    <Grid container sx={{ justifyContent: 'center', alignItems: 'center' }}>
                      <ProjectsEmptyState
                        filtered
                        onClearFilters={clearProjectFilter}
                      />
                    </Grid>
                  ))}
                <Grid>
                  <FloatingActionButton
                    onClick={toggleModalProjectCreation}
                    content={t('newProject')}
                    assistantControl="new-project"
                    Icon={<AddIcon />}
                  />
                  <div>
                    <DrawerCreateProject
                      InitializeProject={InitializeProject}
                      toggleModalProjectCreation={toggleModalProjectCreation}
                      modalCreateProjectIsOpen={modalCreateProjectIsOpen}
                    />
                  </div>
                </Grid>
                <PaginationControls
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={setCurrentPage}
                />
              </Grid>
            )}
            {openModalConfirmReopenProject && (
              <MMUModal
                openModal={openModalConfirmReopenProject}
                setOpenModal={setOpenModalConfirmReopenProject}
                width={400}
              >
                <ModalProjectAlreadyOpenByUser
                  onConfirm={confirmForceOpen}
                  onCancel={cancelForceOpen}
                />
              </MMUModal>
            )}
          </Grid>
        </Grid>
      </Box>
    </>
  );
};
