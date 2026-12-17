import { Card, CardActions, SelectChangeEvent, Tooltip, Typography, } from '@mui/material';
import Grid from '@mui/material/Grid';
import { MMUModal } from './modal.tsx';
import { pageColumn } from './pageColumn.ts';
import { Dispatch, ReactNode, SetStateAction, useCallback, useState, } from 'react';
import { MMUModalEdit } from './MMUModalEdit.tsx';
import { ITEM_RIGHTS, MEDIA_TYPES, OBJECT_ORIGIN, OBJECT_TYPES, } from '../../utils/mmu_types.ts';
import { LinkCheckBadge } from '../../features/link-check/components/LinkCheckBadge.tsx';
import dayjs, { Dayjs } from 'dayjs';
import { useTranslation } from 'react-i18next';
import { ModalConfirmDelete } from '../../features/projects/components/ModalConfirmDelete.tsx';
import { ModalButton } from './ModalButton.tsx';
import CancelIcon from '@mui/icons-material/Cancel';
import useFetchThumbnailsUrl from '../../utils/customHooks/useFetchThumbnailsUrl.ts';
import { LoadingSpinner } from './loadingSpinner.tsx';
import { Snapshot } from '../../features/projects/types/types.ts';
import { MMUCardIcon } from './MMUCardIcon.tsx';
import { ListItem } from 'components/types.ts';
import DownloadIcon from '@mui/icons-material/Download';
import type { EditSuggestions } from '../../features/assistant/manifestProposal.ts';
import { fileServerUrl, hostedFileUrl } from '../../utils/mediaUrls.ts';

interface IMMUCardProps<T, X> {
  id: number;
  rights: ITEM_RIGHTS;
  description: string;
  HandleOpenModal: () => void;
  openModal: boolean;
  DefaultButton?: ReactNode;
  EditorButton?: ReactNode;
  itemLabel: string;
  handleSelectorChange?: (
    itemList: ListItem,
    eventValue: string,
    itemId: number,
    owner: any,
    // false: the change was refused, the selector goes back to the old value.
  ) => Promise<void | boolean>;
  listOfItem?: ListItem[];
  deleteItem?: (itemId: number) => void;
  duplicateItem?: (itemId: number, copyAnnotations?: boolean) => void;
  getOptionLabel?: (option: any, searchInput: string) => string;
  AddAccessListItemFunction?: (itemId: number) => Promise<void>;
  item: T;
  searchModalEditItem?: (partialString: string) => Promise<any[]> | any[];
  setItemToAdd?: Dispatch<SetStateAction<any>>;
  updateItem?: (item: T) => void | Promise<void>;
  getAccessToItem?: (itemId: number) => Promise<any>;
  removeAccessListItemFunction?: (
    itemId: number,
    accessItemId: number,
  ) => Promise<void>;
  setItemList?: Dispatch<SetStateAction<X[]>>;
  searchBarLabel?: string;
  thumbnailUrl?: string | null;
  metadata?: Record<string, string>;
  isGroups?: boolean;
  objectTypes: OBJECT_TYPES;
  getGroupByOption?: (option: any) => string;
  handleRemoveFromList?: (
    manifestId: number,
    share: string | undefined,
  ) => Promise<void> | void;
  ownerId: number;
  fetchItems?: () => void;
  handleReplaceItem?: (
    file: File,
    itemId: number,
    itemName: string,
    hash: string,
  ) => Promise<void>;
  thumbnailRefreshKey?: number;
  /**
   * The assistant (in the dock) works on this edit form: the modal opens
   * in the page column, so the dock beside it stays usable.
   */
  besideAssistant?: boolean;
  /** Values suggested by the assistant for the edit form. */
  assistantSuggestions?: EditSuggestions;
  /** Changing it rebuilds the edit form (values saved elsewhere). */
  editFormKey?: number;
}

const MMUCard = <
  T extends {
    created_at: Dayjs;
    id: number;
    mediaTypes?: MEDIA_TYPES;
    origin?: OBJECT_ORIGIN;
    path?: string;
    hash?: string;
    share?: string;
    shared?: boolean;
    snapshots?: Snapshot[];
    thumbnailUrl?: string;
    title?: string;
    updated_at: Dayjs;
    url?: string;
  },
  X extends { id: number },
>({
  AddAccessListItemFunction,
  besideAssistant,
  assistantSuggestions,
  editFormKey,
  DefaultButton,
  EditorButton,
  HandleOpenModal,
  deleteItem,
  description,
  duplicateItem,
  fetchItems,
  getAccessToItem,
  getGroupByOption,
  getOptionLabel,
  handleRemoveFromList,
  handleReplaceItem,
  handleSelectorChange,
  id,
  isGroups,
  item,
  itemLabel,
  listOfItem,
  metadata,
  objectTypes,
  openModal,
  ownerId,
  removeAccessListItemFunction,
  rights,
  searchBarLabel,
  searchModalEditItem,
  setItemList,
  setItemToAdd,
  thumbnailRefreshKey,
  updateItem,
}: IMMUCardProps<T, X>) => {
  const [searchInput, setSearchInput] = useState<string>('');
  const [openRemoveItemFromListModal, setOpenRemoveItemFromListModal] =
    useState(false);
  const [isLoading, thumbnailUrl] = useFetchThumbnailsUrl({
    item,
    refreshKey: thumbnailRefreshKey,
  });
  const { t, i18n } = useTranslation();

  const fetchData = useCallback(async () => {
    if (getAccessToItem && setItemList) {
      const list = await getAccessToItem(item.id);
      setItemList(list);
    }
  }, [getAccessToItem, item.id, setItemList]);

  const handleRemoveAccessListItem = async (accessItemId: number) => {
    if (removeAccessListItemFunction) {
      await removeAccessListItemFunction(item.id, accessItemId);
    }
    fetchData();
  };

  const handleAddAccessListItem = async () => {
    if (AddAccessListItemFunction) {
      await AddAccessListItemFunction(item.id);
    }
    fetchData();
  };

  const handleChangeSelectedItem =
    (itemSelected: ListItem) => async (event: SelectChangeEvent<string>) => {
      if (handleSelectorChange) {
        return handleSelectorChange(
          itemSelected,
          event.target.value,
          item.id,
          item,
        );
      }
    };

  // A reader removes an item from their list; for a group, they leave it.
  const removeFromListLabels =
    objectTypes === OBJECT_TYPES.GROUP
      ? {
          tooltip: 'leaveGroupTooltip',
          confirm: 'confirm_leave_group',
          button: 'leaveGroupButton',
        }
      : {
          tooltip:
            objectTypes === OBJECT_TYPES.MANIFEST
              ? 'removeManifestFromList'
              : objectTypes === OBJECT_TYPES.MEDIA
                ? 'removeMediaFromList'
                : 'removeProjectFromList',
          confirm: 'confirm_remove_item_from_list',
          button: 'removeFromMyList',
        };

  const handleConfirmRemoveFromListModal = () => {
    setOpenRemoveItemFromListModal((prev) => !prev);
  };

  const getDownloadUrl = (): string | undefined => {
    if (item.path && fileServerUrl()) {
      return hostedFileUrl(item);
    }
    if (item.path && !fileServerUrl()) {
      return item.path;
    }
    return item.url;
  };

  const downloadUrl =
    objectTypes === OBJECT_TYPES.MEDIA && item.origin !== OBJECT_ORIGIN.LINK
      ? getDownloadUrl()
      : undefined;

  const getDownloadFilename = (): string => {
    if (item.path) {
      const last = item.path.split('/').pop();
      if (last) return last;
    }
    if (item.title) return item.title;
    return 'media';
  };

  const handleDownloadClick = async (): Promise<void> => {
    if (!downloadUrl) return;

    const response = await fetch(downloadUrl, {});
    if (!response.ok) return;

    const blob = await response.blob();
    const blobUrl = window.URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = getDownloadFilename();
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(blobUrl);
  };

  return (
    <Card>
      {/* The row shrinks with the page instead of making it scroll sideways
          (the assistant dock takes part of the width): title and description
          get an ellipsis, and on a narrow page the buttons wrap below. */}
      <Grid container sx={{ alignItems: 'center', minHeight: 100 }}>
        <Grid
          container
          wrap="nowrap"
          spacing={1}
          sx={{ alignItems: 'center', flex: '1 1 320px', minWidth: 0 }}
        >
          {/* The image's width, not a share of the row (a share is narrower
              than the image, which then runs under the title). Block image:
              a broken one keeps its 80px box instead of a line of alt text. */}
          <Grid sx={{ flex: '0 0 90px', overflow: 'hidden' }}>
            {isLoading ? (
              <Grid sx={{ ml: 2 }}>
                <LoadingSpinner />
              </Grid>
            ) : (
              <img
                src={thumbnailUrl}
                alt={t('thumbnailMissing')}
                style={{
                  display: 'block',
                  height: 80,
                  width: 80,
                  objectFit: 'contain',
                  marginLeft: 10,
                }}
                loading="lazy"
                decoding="async"
              />
            )}
          </Grid>

          <Grid
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              flexShrink: 0,
            }}
          >
            <MMUCardIcon item={item} objectTypes={objectTypes} />
            {(objectTypes === OBJECT_TYPES.MANIFEST ||
              objectTypes === OBJECT_TYPES.MEDIA) && (
              <LinkCheckBadge
                resource={
                  objectTypes === OBJECT_TYPES.MANIFEST ? 'manifest' : 'media'
                }
                id={item.id}
              />
            )}
          </Grid>

          <Grid size={{ sm: 4 }} sx={{ minWidth: 0 }}>
            <Tooltip title={itemLabel} placement="bottom-start">
              <Typography
                variant="subtitle1"
                sx={{
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                  whiteSpace: 'nowrap',
                  maxWidth: 400,
                }}
              >
                {itemLabel}
              </Typography>
            </Tooltip>
          </Grid>

          <Grid size={{ sm: 4 }} sx={{ minWidth: 0 }}>
            <Tooltip title={description}>
              <Typography
                variant="subtitle1"
                sx={{
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                  whiteSpace: 'nowrap',
                  maxWidth: 500,
                }}
              >
                {description}
              </Typography>
            </Tooltip>
          </Grid>

          <Grid
            size={{ xs: 1, sm: 1 }}
            sx={{
              flexShrink: 0,
              flexBasis: 100,
              maxWidth: 100,
              minWidth: 100,
              textAlign: 'right',
            }}
          >
            {item.updated_at && (
              <Tooltip
                title={t('lastEdited', {
                  date: dayjs(item.updated_at)
                    .locale(i18n.language)
                    .format('LLLL'),
                })}
              >
                <Typography
                  variant="subtitle1"
                  sx={{
                    textOverflow: 'ellipsis',
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {dayjs(item.updated_at)
                    .locale(i18n.language)
                    .format('ddd, D MMM')}
                </Typography>
              </Tooltip>
            )}
          </Grid>
        </Grid>

        <Grid
          sx={{
            alignSelf: 'center',
            ml: 'auto',
            // 300px so the buttons line up across rows, more if they need it.
            flex: '0 0 300px',
            minWidth: 'max-content',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'end',
          }}
        >
          <CardActions sx={{ p: 2 }}>
            <Grid container wrap="nowrap" spacing={1} sx={{ alignItems: 'center' }}>
              {Boolean(id) && (
                <Grid sx={{ display: 'flex', alignItems: 'center' }}>
                  {rights === ITEM_RIGHTS.READER ? (
                    <ModalButton
                      tooltipButton={t(removeFromListLabels.tooltip)}
                      onClickFunction={handleConfirmRemoveFromListModal}
                      icon={<CancelIcon />}
                      disabled={false}
                    />
                  ) : (
                    EditorButton
                  )}
                </Grid>
              )}
              {downloadUrl && (
                <Grid>
                  <ModalButton
                    tooltipButton={t('downloadMedia')}
                    onClickFunction={handleDownloadClick}
                    disabled={!downloadUrl}
                    icon={<DownloadIcon />}
                  />
                </Grid>
              )}
              {DefaultButton && (
                <Grid sx={{ display: 'flex', alignItems: 'center' }}>
                  {DefaultButton}
                </Grid>
              )}
            </Grid>
          </CardActions>

          <MMUModal
            width={1000}
            openModal={openModal}
            setOpenModal={HandleOpenModal}
            fullScreenOnMobile
            container={besideAssistant ? pageColumn : undefined}
          >
              <MMUModalEdit
                key={editFormKey}
                assistantSuggestions={assistantSuggestions}
                HandleOpenModalEdit={HandleOpenModal}
                deleteItem={deleteItem}
                description={description}
                duplicateItem={duplicateItem}
                fetchData={fetchData}
                fetchItems={fetchItems}
                getGroupByOption={getGroupByOption}
                getOptionLabel={getOptionLabel}
                handleAddAccessListItem={handleAddAccessListItem}
                handleDeleteAccessListItem={handleRemoveAccessListItem}
                handleReplaceItem={handleReplaceItem}
                handleSelectorChange={handleChangeSelectedItem}
                isGroups={isGroups}
                item={item}
                itemLabel={itemLabel}
                listOfItem={listOfItem}
                metadata={metadata || undefined}
                objectTypes={objectTypes}
                ownerId={ownerId}
                rights={rights}
                searchBarLabel={searchBarLabel ?? ''}
                searchInput={searchInput}
                searchModalEditItem={searchModalEditItem}
                setItemToAdd={setItemToAdd}
                setSearchInput={setSearchInput}
                thumbnailUrl={thumbnailUrl as string}
                updateItem={updateItem}
              />
          </MMUModal>
        </Grid>
      </Grid>

      <MMUModal
        width={400}
        openModal={openRemoveItemFromListModal}
        setOpenModal={handleConfirmRemoveFromListModal}
      >
        <ModalConfirmDelete
          deleteItem={handleRemoveFromList!}
          itemId={item.id}
          share={item.share}
          content={t(removeFromListLabels.confirm, {
            itemName: item.title ?? 'item',
          })}
          buttonLabel={t(removeFromListLabels.button)}
        />
      </MMUModal>
    </Card>
  );
};

export default MMUCard;
