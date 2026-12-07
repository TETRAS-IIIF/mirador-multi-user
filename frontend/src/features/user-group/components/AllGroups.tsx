import { User } from '../../auth/types/types.ts';
import { Box, Grid, IconButton, Tooltip } from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CreateGroupDto, LinkUserGroup, UserGroup } from '../types/types.ts';
import { FloatingActionButton } from '../../../components/elements/FloatingActionButton.tsx';
import AddIcon from '@mui/icons-material/Add';
import { DrawerCreateGroup } from './DrawerCreateGroup.tsx';
import { createGroup } from '../api/createGroup.ts';
import { SearchBar } from '../../../components/elements/SearchBar.tsx';
import { GroupsEmptyState } from '../../../components/elements/ListEmptyStates.tsx';
import MMUCard from '../../../components/elements/MMUCard.tsx';
import { ChangeAccessToGroup } from '../api/ChangeAccessToGroup.ts';
import { deleteGroup } from '../api/deleteGroup.ts';
import { grantAccessToGroup } from '../api/grantAccessToGroup.ts';
import { removeAccessToGroup } from '../api/removeAccessToGroup.ts';
import { lookingForUsers } from '../api/lookingForUsers.ts';
import { ModalButton } from '../../../components/elements/ModalButton.tsx';
import ModeEditIcon from '@mui/icons-material/ModeEdit';
import { UpdateGroup } from '../api/updateGroup.ts';
import { GetAllGroupUsers } from '../api/getAllGroupUsers.ts';
import { ListItem } from '../../../components/types.ts';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
import { errorStatus } from '../../../utils/errorMessage.ts';
import { useTranslation } from 'react-i18next';
import { SortItemSelector } from '../../../components/elements/sortItemSelector.tsx';
import ArrowDropUpIcon from '@mui/icons-material/ArrowDropUp';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import { leavingGroup } from '../api/leavingGroup.ts';
import {
  TITLE,
  UPDATED_AT,
  useCurrentPageData,
} from '../../../utils/customHooks/filterHook.ts';
import { ITEM_RIGHTS, OBJECT_TYPES } from '../../../utils/mmu_types.ts';

interface allGroupsProps {
  user: User;
  fetchGroups: () => void;
  groups: UserGroup[];
}

export const AllGroups = ({
  user,
  fetchGroups,
  groups,
}: allGroupsProps) => {
  const [modalGroupCreationIsOpen, setModalGroupCreationIsOpen] =
    useState(false);
  const [openModalGroupId, setOpenModalGroupId] = useState<number | null>(null); // Updated state
  const [userToAdd, setUserToAdd] = useState<LinkUserGroup | null>(null);
  const [userPersonalGroupList, setUserPersonalGroupList] = useState<
    LinkUserGroup[]
  >([]);
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const [sortField, setSortField] = useState<keyof UserGroup>(UPDATED_AT);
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
    items: groups,
    itemsPerPage,
    filter: groupFilter,
  });

  useEffect(() => {
    fetchGroups();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, [openModalGroupId, user]);
  const handleCreateGroup = async (title: string) => {
    try {
      const userGroupToCreate: CreateGroupDto = {
        title: title,
        ownerId: user.id,
        user: user,
      };
      const groupCreated = await createGroup(userGroupToCreate);
      fetchGroups();
      HandleOpenModal(groupCreated.id);
    } catch (error) {
      console.error(error);
      toastError(t, {
        what: t('groupCreateFailed', { title }),
        error,
        retry: () => handleCreateGroup(title),
      });
    }
  };

  const toggleModalGroupCreation = useCallback(() => {
    setModalGroupCreationIsOpen(!modalGroupCreationIsOpen);
  }, [modalGroupCreationIsOpen, setModalGroupCreationIsOpen]);

  const getOptionLabelForEditModal = (
    option: LinkUserGroup,
    searchInput: string,
  ): string => {
    const user = option.user;
    if (user.name.toLowerCase().includes(searchInput.toLowerCase())) {
      return user.name;
    }
    return user.name;
  };

  const handleChangeRights = async (
    group: ListItem,
    eventValue: string,
    groupId: number,
  ) => {
    const userToUpdate = userPersonalGroupList.find(
      (user) => user.user.id === group.id,
    );
    try {
      await ChangeAccessToGroup(groupId, {
        groupId: group.id,
        rights: eventValue as ITEM_RIGHTS,
        userId: userToUpdate!.user.id,
      });
    } catch (error) {
      console.error(error);
      // No Retry: the selector goes back to the old rights, pick them again.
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

  const HandleOpenModal = useCallback(
    (groupId: number) => {
      setOpenModalGroupId(openModalGroupId === groupId ? null : groupId); // Updated logic
    },
    [openModalGroupId, setOpenModalGroupId],
  );

  const handleDeleteGroup = async (groupId: number) => {
    try {
      await deleteGroup(groupId);
    } catch (error) {
      console.error(error);
      // The edit dialog stays open on the group.
      toastError(t, {
        what: t('groupDeleteFailed'),
        error,
        retry: () => handleDeleteGroup(groupId),
      });
      return;
    }
    setOpenModalGroupId(null);
    fetchGroups();
  };

  const updateGroup = async (groupUpdated: UserGroup) => {
    await UpdateGroup(groupUpdated);
    fetchGroups();
  };

  const grantingAccessToGroup = async (user_group_id: number) => {
    if (userToAdd == null) {
      toast.error(t('selectItemToast'));
      return;
    }
    const user_group = groups.find((groups) => groups.id === user_group_id);
    try {
      await grantAccessToGroup(userToAdd.user, user_group!);
    } catch (error) {
      console.error(error);
      // The user stays selected in the search field: Add sends it again.
      toastError(t, {
        what: t('accessAddFailed', { name: userToAdd.user.name }),
        error,
        inputKept: true,
      });
    }
  };
  const listOfUserPersonalGroup = useMemo(() => {
    return userPersonalGroupList.map((userPersonalGroup) => ({
      id: userPersonalGroup.user.id,
      title: userPersonalGroup.user.name,
      rights: userPersonalGroup.rights,
      personalOwnerGroupId: userPersonalGroup.personalOwnerGroupId,
    }));
  }, [userPersonalGroupList]);

  const handleRemoveUser = async (groupId: number, userToRemoveId: number) => {
    try {
      await removeAccessToGroup(groupId, userToRemoveId);
    } catch (error) {
      console.error(error);
      toastError(t, { what: t('accessRemoveFailed'), error });
    }
    fetchGroups();
  };

  const handleLeaveGroup = async (groupId: number) => {
    try {
      await leavingGroup(groupId);
    } catch (error) {
      console.error(error);
      toastError(t, {
        what: t('groupLeaveFailed'),
        error,
        retry: () => handleLeaveGroup(groupId),
      });
      return;
    }
    return fetchGroups();
  };

  const handleGroupFilter = (filter: string | null) => {
    setGroupFilter(filter);
    setCurrentPage(1);
  };

  // The search bar keeps its own text: a new key empties it.
  const [searchKey, setSearchKey] = useState(0);
  const clearGroupFilter = () => {
    handleGroupFilter(null);
    setSearchKey((key) => key + 1);
  };

  return (
    <>
      <Box sx={{ flexGrow: 1, padding: 2 }}>
        <Grid container wrap="nowrap" sx={{ flexDirection: 'column' }}>
          <Grid
            container
            direction="row"
            spacing={2}
            sx={{
              justifyContent: 'flex-end',
              alignItems: 'center',
              position: 'sticky',
              top: 0,
              zIndex: 1000,
              backgroundColor: '#dcdcdc',
              paddingBottom: '18px',
            }}
          >
            <Grid>
              <SearchBar
                key={searchKey}
                label={t('filterGroups')}
                setFilter={handleGroupFilter}
              />
            </Grid>
            <Grid>
              <SortItemSelector<UserGroup>
                sortField={sortField}
                setSortField={setSortField}
                fields={[TITLE, UPDATED_AT]}
              />
            </Grid>
            <Grid>
              <Tooltip title={t(sortOrder === 'asc' ? 'sortAsc' : 'sortDesc')}>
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
          <Grid
            container
            spacing={2}
            wrap="nowrap"
            sx={{ flexDirection: 'column', marginBottom: '40px' }}
          >
            {!groups.length && (
              <Grid
                container
                sx={{ justifyContent: 'center', marginTop: '10px' }}
              >
                <GroupsEmptyState onCreate={toggleModalGroupCreation} />
              </Grid>
            )}
            {groups.length > 0 &&
              (currentPageData.length > 0 ? (
                currentPageData.map((group: UserGroup) => (
                  <Grid key={group.id}>
                    <MMUCard
                      ownerId={group.ownerId}
                      objectTypes={OBJECT_TYPES.GROUP}
                      isGroups={true}
                      thumbnailUrl={
                        group.thumbnailUrl ? group.thumbnailUrl : null
                      }
                      searchBarLabel={t('searchUser')}
                      rights={group.rights!}
                      itemLabel={group.title}
                      openModal={openModalGroupId === group.id}
                      getOptionLabel={getOptionLabelForEditModal}
                      deleteItem={handleDeleteGroup}
                      item={group}
                      updateItem={updateGroup}
                      HandleOpenModal={() => HandleOpenModal(group.id)}
                      id={group.id}
                      AddAccessListItemFunction={grantingAccessToGroup}
                      EditorButton={
                        <ModalButton
                          tooltipButton={t('editGroupTooltip')}
                          disabled={false}
                          icon={<ModeEditIcon />}
                          onClickFunction={() => HandleOpenModal(group.id)}
                        />
                      }
                      getAccessToItem={GetAllGroupUsers}
                      listOfItem={listOfUserPersonalGroup}
                      removeAccessListItemFunction={handleRemoveUser}
                      searchModalEditItem={lookingForUsers}
                      setItemList={setUserPersonalGroupList}
                      setItemToAdd={setUserToAdd}
                      description={group.description}
                      handleSelectorChange={handleChangeRights}
                      handleRemoveFromList={handleLeaveGroup}
                    />
                  </Grid>
                ))
              ) : (
                <Grid container sx={{ justifyContent: 'center', alignItems: 'center' }}>
                  <GroupsEmptyState
                    filtered
                    onClearFilters={clearGroupFilter}
                  />
                </Grid>
              ))}
            <PaginationControls
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          </Grid>
          <FloatingActionButton
            onClick={toggleModalGroupCreation}
            content={t('newGroup')}
            assistantControl="new-group"
            Icon={<AddIcon />}
          />
          <DrawerCreateGroup
            handleCreatGroup={handleCreateGroup}
            modalCreateGroup={modalGroupCreationIsOpen}
            toggleModalGroupCreation={toggleModalGroupCreation}
          />
        </Grid>
      </Box>
    </>
  );
};
