import { Media } from '../types/types.ts';
import MMUCard from '../../../components/elements/MMUCard.tsx';
import { OBJECT_TYPES } from '../../../utils/mmu_types.ts';
import { ModalButton } from '../../../components/elements/ModalButton.tsx';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ModeEditIcon from '@mui/icons-material/ModeEdit';
import { ListItem } from '../../../components/types.ts';
import { Dispatch, SetStateAction } from 'react';
import { ProjectGroup } from '../../projects/types/types.ts';
import { LinkUserGroup } from '../../user-group/types/types.ts';
import { useTranslation } from 'react-i18next';
import { Grid } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import placeholder from 'assets/Placeholder.svg';
import { hostedFileUrl } from '../../../utils/mediaUrls.ts';

interface IMediaCardProps {
  media: Media;
  handleGrantAccess: (itemId: number) => Promise<void>;
  HandleCopyToClipBoard: (string: string) => void;
  HandleOpenModal: (id: number) => void;
  HandleDeleteMedia: (itemId: number) => void;
  getAccessToMedia: (itemId: number) => Promise<any>;
  getOptionLabel: (option: any, searchInput: string) => string;
  listOfGroup: ListItem[];
  openModalMediaId: number | null;
  handleRemoveAccessToMedia: (
    itemId: number,
    accessItemId: number,
  ) => Promise<void>;
  handleLookingForUserGroups: (partialString: string) => Promise<any[]> | any[];
  setGroupList: Dispatch<SetStateAction<ProjectGroup[]>>;
  setUserToAdd: Dispatch<SetStateAction<LinkUserGroup | null>>;
  HandleUpdateMedia: (item: Media) => void;
  handleChangeRights: (
    itemList: ListItem,
    eventValue: string,
    itemId: number,
    owner: any,
    // false: the change was refused, the selector goes back to the old value.
  ) => Promise<void | boolean>;
  getGroupByOption: (option: any) => string;
  handleRemoveMediaFromList: (
    mediaId: number,
    share: string | undefined,
  ) => void;
  ownerId: number;
  handleReplaceItem: (
    file: File,
    itemId: number,
    itemName: string,
    hash: string,
  ) => Promise<void>;
  thumbnailRefreshKey: number;
}

export const MediaCard = ({
  getGroupByOption,
  getAccessToMedia,
  getOptionLabel,
  HandleCopyToClipBoard,
  HandleDeleteMedia,
  HandleOpenModal,
  HandleUpdateMedia,
  handleChangeRights,
  handleGrantAccess,
  handleLookingForUserGroups,
  handleRemoveAccessToMedia,
  handleRemoveMediaFromList,
  listOfGroup,
  media,
  openModalMediaId,
  ownerId,
  setGroupList,
  setUserToAdd,
  thumbnailRefreshKey,
  handleReplaceItem,
}: IMediaCardProps) => {
  const { t } = useTranslation();

  return (
    <MMUCard
      AddAccessListItemFunction={handleGrantAccess}
      DefaultButton={
        <Grid container spacing={1} sx={{ flexDirection: 'row' }} wrap="nowrap">
          <Grid>
            <ModalButton
              tooltipButton={t('tooltipMediaLink')}
              onClickFunction={
                media.path
                  ? () =>
                      HandleCopyToClipBoard(
                        hostedFileUrl(media),
                      )
                  : () => HandleCopyToClipBoard(media.url)
              }
              disabled={false}
              icon={<ContentCopyIcon />}
            />
          </Grid>
          <Grid>
            <ModalButton
              tooltipButton={t('openInNewTab')}
              onClickFunction={
                media.path
                  ? () =>
                      window.open(
                        hostedFileUrl(media),
                        '_blank',
                      )
                  : () => window.open(media.url, '_blank')
              }
              disabled={false}
              icon={<OpenInNewIcon />}
            />
          </Grid>
        </Grid>
      }
      EditorButton={
        <ModalButton
          tooltipButton={t('editMedia')}
          onClickFunction={() => HandleOpenModal(media.id)}
          icon={<ModeEditIcon />}
          disabled={false}
        />
      }
      handleReplaceItem={handleReplaceItem}
      HandleOpenModal={() => HandleOpenModal(media.id)}
      deleteItem={() => HandleDeleteMedia(media.id)}
      description={media.description}
      getAccessToItem={getAccessToMedia}
      getGroupByOption={getGroupByOption}
      getOptionLabel={getOptionLabel}
      handleRemoveFromList={() =>
        handleRemoveMediaFromList(
          media.id,
          media.share ? media.share : undefined,
        )
      }
      handleSelectorChange={handleChangeRights}
      id={media.id}
      item={media}
      itemLabel={media.title}
      listOfItem={listOfGroup}
      metadata={media.metadata}
      objectTypes={OBJECT_TYPES.MEDIA}
      openModal={openModalMediaId === media.id}
      ownerId={ownerId}
      removeAccessListItemFunction={handleRemoveAccessToMedia}
      rights={media.rights}
      searchBarLabel={t('searchUsersOrGroups')}
      searchModalEditItem={handleLookingForUserGroups}
      setItemList={setGroupList}
      setItemToAdd={setUserToAdd}
      thumbnailRefreshKey={thumbnailRefreshKey}
      thumbnailUrl={media.thumbnailUrl ? media.thumbnailUrl : placeholder}
      updateItem={HandleUpdateMedia}
    />
  );
};
