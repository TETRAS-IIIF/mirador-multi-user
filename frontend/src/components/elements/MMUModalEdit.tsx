import {
  Badge,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  Grid,
  SelectChangeEvent,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  ChangeEvent,
  Dispatch,
  SetStateAction,
  SyntheticEvent,
  useCallback,
  useEffect,
  useState,
} from 'react';
import SaveIcon from '@mui/icons-material/Save';
import { ItemList } from './ItemList.tsx';
import { MMUModal } from './modal.tsx';
import { ModalConfirmDelete } from '../../features/projects/components/ModalConfirmDelete.tsx';
import { ListItem } from '../types.ts';
import CancelIcon from '@mui/icons-material/Cancel';
import {
  ITEM_RIGHTS,
  MEDIA_TYPES,
  OBJECT_ORIGIN,
  OBJECT_TYPES,
} from '../../utils/mmu_types.ts';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers';
import dayjs, { Dayjs } from 'dayjs';
import { a11yProps } from './SideBar/allyProps.tsx';
import { CustomTabPanel } from './CustomTabPanel.tsx';
import { AssistantSuggestion } from '../../features/assistant/components/AssistantSuggestion.tsx';
import type { EditSuggestions } from '../../features/assistant/manifestProposal.ts';
import { MetadataForm } from '../../features/metadata/components/metadataForm.tsx';
import { getMetadataFormat } from '../../features/metadata/api/getMetadataFormat.ts';
import { useUser } from '../../utils/auth.tsx';
import { createMetadataForItem } from '../../features/metadata/api/createMetadataForItem.ts';
import { gettingMetadataForObject } from '../../features/metadata/api/gettingMetadataForObject.ts';
import { labelMetadata } from '../../features/metadata/types/types.ts';
import { uploadMetadataFormat } from '../../features/metadata/api/uploadMetadataFormat.ts';
import { MetadataSuggestions } from '../../features/metadata/components/MetadataSuggestions.tsx';
import toast from 'react-hot-toast';
import { toastError } from '../../utils/toastError.tsx';
import { fetchManifest } from '../../features/manifest/api/fetchManifest.ts';
import { updateManifestJson } from '../../features/manifest/api/updateManifestJson.ts';
import { Selector } from '../Selector.tsx';
import { useTranslation } from 'react-i18next';
import { NoteTemplate } from './CustomizationEditModal/NoteTemplate.tsx';
import {
  Project,
  Snapshot,
  Template,
} from '../../features/projects/types/types.ts';
import { TagMaker } from './TagsFactory/TagMaker.tsx';

import { SnapshotFactory } from './SnapshotFactory.tsx';
import { isValidUrl } from '../../utils/utils.ts';
import JsonEditorWithControls from './jsonAvancedEditor.tsx';
import { ManifestCanvasesTab } from '../../features/manifest/component/ManifestCanvasesTab.tsx';
import { useManifestCanvasEditor } from '../../features/manifest/hooks/useManifestCanvasEditor.ts';
import { resolveCanvasMedia } from '../../features/manifest/api/resolveCanvasMedia.ts';
import { searchAnnotations } from '../../features/mirador/api/annotationApi.ts';
import { getEditorLanguageFromMedia } from '../../features/media/utils/utils.ts';
import { AdvancedTextEditor } from '../../features/media/component/AdvancedTextEditor.tsx';
import { ReplaceModalContent } from '../../features/projects/ReplaceModalContent.tsx';
import { isAssistantEnabled } from '../../features/assistant/api.ts';
import { AssistantSettingsTab } from '../../features/assistant/components/AssistantSettingsTab.tsx';
import {
  readAssistantSettings,
  withAssistantSettings,
} from '../../features/assistant/projectSettings.ts';
import { hostedFileUrl } from '../../utils/mediaUrls.ts';
import {
  useDiscardConfirm,
  useUnsavedChangesGuard,
} from '../../utils/customHooks/useUnsavedChangesGuard.tsx';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';
import { ExploreTab } from '../../features/explore/components/ExploreTab.tsx';
import { ManifestJsonChecks } from '../../features/manifest/validation/ManifestJsonChecks.tsx';
import { toastManifestSaveError } from '../../features/manifest/validation/toastManifestSaveError.tsx';
import { ManifestPreviewDialog } from '../../features/manifest/component/ManifestPreviewDialog.tsx';
import VisibilityIcon from '@mui/icons-material/Visibility';

/** Value of the "Canvases" tab (manifests). */
const CANVASES_TAB = 8;
/** Value of the "Snapshots" tab (projects). */
const SNAPSHOTS_TAB = 6;
/** Value of the "Explore" tab (projects, while Explore is on). */
const EXPLORE_TAB = 9;

interface ModalItemProps<T> {
  HandleOpenModalEdit: () => void;
  deleteItem?: (itemId: number) => void;
  description: string;
  duplicateItem?: (itemId: number, copyAnnotations?: boolean) => void;
  fetchData: () => Promise<void>;
  getOptionLabel?: (option: { title: string }, searchInput: string) => string;
  handleAddAccessListItem: () => void;
  handleCreateSnapshot?: (projectId: number) => void;
  handleDeleteAccessListItem: (itemId: number) => void;
  handleDeleteSnapshot?: (snapshotId: number, projectId: number) => void;
  handleSelectorChange: (
    listItem: ListItem,
  ) => (event: SelectChangeEvent) => Promise<void | boolean>;
  getGroupByOption?: (option: any) => string;
  isGroups?: boolean;
  item: T;
  itemLabel: string;
  listOfItem?: ListItem[];
  metadata?: Record<string, string>;
  objectTypes?: OBJECT_TYPES;
  ownerId: number;
  rights: ITEM_RIGHTS;
  searchBarLabel: string;
  searchInput: string;
  searchModalEditItem?: (partialString: string) => Promise<any[]> | any[];
  setItemToAdd?: Dispatch<SetStateAction<{ title: string } | null>>;
  setSearchInput: Dispatch<SetStateAction<string>>;
  thumbnailUrl?: string | null;
  /** Saves the item. Must reject when the save fails: the dialog then stays open. */
  updateItem?: (newItem: T) => void | Promise<void>;
  fetchItems?: () => void;
  handleReplaceItem?: (
    file: File,
    itemId: number,
    itemName: string,
    hash: string,
  ) => Promise<void>;
  /** Values suggested by the assistant: accepted into the form, saved with SAVE. */
  assistantSuggestions?: EditSuggestions;
}

type MetadataFormat = {
  id: number;
  title: string;
  creatorId: number;
  metadata: MetadataFormatField[];
};

type MetadataFormatField = {
  term: string;
  label: string;
  uri: string;
  definition: string;
  comment?: string;
};
type MetadataFields = {
  [key: string]: string;
};

type MetadataArray = MetadataFormat[];

export const MMUModalEdit = <
  T extends {
    created_at: Dayjs;
    hash?: string;
    id: number;
    noteTemplate?: Template[];
    origin?: OBJECT_ORIGIN;
    ownerId?: number;
    path?: string;
    personalOwnerGroupId?: number;
    rights?: ITEM_RIGHTS;
    snapshots?: Snapshot[];
    tags?: string[];
    title?: string;
    userWorkspace?: Record<string, string>;
    mediaTypes?: MEDIA_TYPES;
    url?: string;
  },
>({
  HandleOpenModalEdit,
  deleteItem,
  description,
  duplicateItem,
  fetchData,
  getGroupByOption,
  getOptionLabel,
  handleAddAccessListItem,
  handleDeleteAccessListItem,
  handleReplaceItem,
  handleSelectorChange,
  isGroups,
  item,
  itemLabel,
  listOfItem,
  metadata,
  objectTypes,
  ownerId,
  rights,
  searchBarLabel,
  searchInput,
  searchModalEditItem,
  setItemToAdd,
  setSearchInput,
  thumbnailUrl,
  updateItem,
  fetchItems,
  assistantSuggestions,
}: ModalItemProps<T>) => {
  const [newItemTitle, setNewItemTitle] = useState(itemLabel);
  const [newItemDescription, setNewItemDescription] = useState(description);
  // Suggestions the user accepted or rejected, per proposal.
  const [settledSuggestions, setSettledSuggestions] = useState<{
    key?: number;
    fields: string[];
  }>({ fields: [] });
  const settled = (field: string) =>
    settledSuggestions.key === assistantSuggestions?.key &&
    settledSuggestions.fields.includes(field);
  const settle = (field: string) =>
    setSettledSuggestions((prev) => ({
      key: assistantSuggestions?.key,
      fields:
        prev.key === assistantSuggestions?.key
          ? [...prev.fields, field]
          : [field],
    }));
  const pendingSuggestion = (field: 'title' | 'description') => {
    const value = assistantSuggestions?.[field];
    return value && !settled(field) ? value : null;
  };
  const metadataSuggestions = (assistantSuggestions?.metadata ?? []).filter(
    (m) => !settled(`metadata.${m.label}`),
  );
  const [newItemThumbnailUrl, setNewItemThumbnailUrl] = useState(thumbnailUrl);
  const [newItemDate, setNewItemDate] = useState<Dayjs | null>(
    dayjs(item.created_at),
  );
  const [newItemMetadataCreator, setNewItemMetadataCreator] = useState(
    metadata?.creator ? metadata.creator : null,
  );
  const [openDeleteModal, setOpenDeleteModal] = useState(false);
  const [openDuplicateModal, setOpenDuplicateModal] = useState(false);
  const [duplicateAnnotations, setDuplicateAnnotations] = useState(true);
  const [openReplaceModal, setOpenReplaceModal] = useState(false);
  const [metadataFormData, setMetadataFormData] = useState<MetadataArray>();
  const [selectedMetadataData, setSelectedMetadataData] =
    useState<MetadataFields>();
  const [tabValue, setTabValue] = useState(0);
  // Assistant settings live in the project's metadata (read by the assistant).
  const showAssistantTab =
    objectTypes === OBJECT_TYPES.PROJECT && isAssistantEnabled();
  const { exploreEnabled } = usePublishSettings();
  // Editing an Explore card needs write rights on the project.
  const showExploreTab =
    objectTypes === OBJECT_TYPES.PROJECT &&
    exploreEnabled &&
    (rights === ITEM_RIGHTS.ADMIN || rights === ITEM_RIGHTS.EDITOR);
  const [exploreCardDirty, setExploreCardDirty] = useState(false);
  const {
    requestClose: requestLeaveExploreCard,
    confirmDialog: exploreCardDialog,
  } = useDiscardConfirm(exploreCardDirty);
  const itemMetadata = (item as { metadata?: Record<string, unknown> })
    .metadata;
  const [initialAssistantSettings] = useState(() =>
    readAssistantSettings(itemMetadata ?? metadata),
  );
  const [assistantSettings, setAssistantSettings] = useState(
    initialAssistantSettings,
  );
  const [metadataEdited, setMetadataEdited] = useState(false);
  const [metadataFormats, setMetadataFormats] = useState<MetadataFormat[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedMetadataFormat, setSelectedMetadataFormat] = useState<
    MetadataFormat | undefined
  >();
  const [advancedText, setAdvancedText] = useState<string>('');

  const loadMediaContent = async (url: string): Promise<string> => {
    const cacheBuster = `t=${Date.now()}`;
    const separator = url.includes('?') ? '&' : '?';
    const finalUrl = `${url}${separator}${cacheBuster}`;

    const response = await fetch(finalUrl, {
      method: 'GET',
      cache: 'no-store',
    });

    if (!response.ok) return '';

    return await response.text();
  };
  useEffect(() => {
    const resolvedUrl = item.url?.includes('.')
      ? item.url
      : hostedFileUrl(item);

    const textContent = async () => {
      if (objectTypes === OBJECT_TYPES.MEDIA && isEditable(item)) {
        const content = await loadMediaContent(resolvedUrl);
        setAdvancedText(content);
      }
    };
    textContent();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, [objectTypes, item]);

  const [
    jsonElementToEditInAdvancedEditor,
    setJsonElementToEditInAdvancedEditor,
  ] = useState<Record<string, string> | undefined>();
  const user = useUser();
  const { t } = useTranslation();

  // Fields saved by SAVE (tags, templates and the advanced editors save on
  // their own). The enclosing modal asks before discarding them.
  const canvasEditor = useManifestCanvasEditor();
  // Manifest shown in the read-only viewer ("Preview"), if any.
  const [previewedManifest, setPreviewedManifest] = useState<object | null>(
    null,
  );
  const isDirty =
    canvasEditor.dirty ||
    newItemTitle !== itemLabel ||
    newItemDescription !== description ||
    (newItemThumbnailUrl ?? '') !== (thumbnailUrl ?? '') ||
    metadataEdited ||
    exploreCardDirty ||
    assistantSettings !== initialAssistantSettings;
  useUnsavedChangesGuard(isDirty);

  const handeUpdateMetadata = (updateData: any) => {
    setMetadataEdited(true);
    setSelectedMetadataData(updateData);
  };

  const [templates, setTemplates] = useState<Template[]>(
    item.noteTemplate ? item.noteTemplate : [],
  );

  const handleSetSelectedMetadataFormat = (
    newFormat: MetadataFormat | undefined,
  ) => {
    setSelectedMetadataFormat(newFormat!);
    const matchingMetadata = metadataFormData!.find(
      (data) => data.title === newFormat!.title,
    );

    if (matchingMetadata) {
      const { metadata } = matchingMetadata;
      if (metadataFormData) {
        const newData = metadataFormData.find(
          (formData) => formData.metadata == metadata,
        );
        if (newData) {
          const metadata = newData.metadata as unknown as Record<
            string,
            string
          >;

          const transformedMetadata: MetadataFields = Object.keys(
            metadata,
          ).reduce((acc, key) => {
            acc[key] = metadata[key]; // Copy the value
            return acc;
          }, {} as MetadataFields);
          setSelectedMetadataData(transformedMetadata);
        }
      }
    }
    if (!matchingMetadata) {
      const labels = extractLabelsFromMetadata(newFormat!);
      setSelectedMetadataData(labels);
    }
  };

  function extractLabelsFromMetadata(selectedMetadataFormat: {
    metadata: MetadataFormatField[];
  }): Record<string, string> {
    const labelsObject: Record<string, string> = {};
    selectedMetadataFormat.metadata.forEach((item) => {
      labelsObject[item.term.toLowerCase()] = '';
    });

    return labelsObject;
  }

  const handleUpdateItem = async () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { rights, ...dataUpdated } = item;
    const itemToUpdate = {
      ...(dataUpdated as T),
      description: newItemDescription,
      thumbnailUrl: newItemThumbnailUrl,
      title: newItemTitle,
      templates: templates,
      // Merged into the metadata sent with the rest: every other key is kept.
      ...(showAssistantTab
        ? {
            metadata: withAssistantSettings(
              itemMetadata ?? metadata,
              assistantSettings,
            ),
          }
        : {}),
    };
    if (
      objectTypes !== OBJECT_TYPES.GROUP &&
      objectTypes &&
      selectedMetadataFormat?.title
    ) {
      await createMetadataForItem(
        objectTypes!,
        dataUpdated.id,
        selectedMetadataFormat!.title,
        selectedMetadataData,
        dataUpdated.ownerId!,
      );
    }
    if (updateItem) {
      await updateItem(itemToUpdate);
    }
  };

  const fetchMetadataFormat = useCallback(async () => {
    setLoading(true);
    try {
      const metadataFormat = await getMetadataFormat(user.data!.id);
      setMetadataFormats(metadataFormat);
      setSelectedMetadataFormat(metadataFormat[0]);
    } catch (error) {
      console.error('Failed to fetch metadata formats', error);
    } finally {
      setLoading(false);
    }
  }, [user.data]);

  const handleFetchMetadataForObject = async () => {
    try {
      if (selectedMetadataFormat !== null) {
        const objectMetadata = await gettingMetadataForObject(
          item.id,
          objectTypes!,
        );
        setMetadataFormData(objectMetadata);
        if (objectMetadata.length < 1) {
          const metadataFormat = await getMetadataFormat(user.data!.id);
          const labels = extractLabelsFromMetadata(metadataFormat[0]);
          setSelectedMetadataData(labels);
        } else {
          setSelectedMetadataData(objectMetadata[0].metadata);
        }
      }
    } catch (error) {
      console.error('Failed to fetch metadata formats', error);
    }
  };

  const handleChangeTitle = (e: ChangeEvent<HTMLInputElement>) => {
    setNewItemTitle(e.target.value);
  };

  const handleChangeThumbnailUrl = (e: ChangeEvent<HTMLInputElement>) => {
    setNewItemThumbnailUrl(e.target.value);
  };

  const handleChangeCreator = (e: ChangeEvent<HTMLInputElement>) => {
    setNewItemMetadataCreator(e.target.value);
  };

  const handleChangeDescription = (e: ChangeEvent<HTMLInputElement>) => {
    setNewItemDescription(e.target.value);
  };

  const handleConfirmDeleteItemModal = () => {
    setOpenDeleteModal(!openDeleteModal);
  };
  const handleConfirmDuplicateItem = () => {
    setOpenDuplicateModal(!openDuplicateModal);
  };

  const handleDuplicateModal = () => {
    // Each duplication starts with the annotations copied.
    setDuplicateAnnotations(true);
    setOpenDuplicateModal(!openDuplicateModal);
  };

  const handleReplaceModal = () => {
    setOpenReplaceModal(!openReplaceModal);
  };
  const handleFetchManifest = async () => {
    try {
      const manifest = await fetchManifest(item.hash!, item.path!);
      setJsonElementToEditInAdvancedEditor(manifest);
      if (manifest) canvasEditor.load(manifest);
    } catch (error) {
      console.error(error);
      toastError(t, {
        what: t('manifestLoadFailed'),
        error,
        id: 'manifest-load-failed',
        retry: handleFetchManifest,
      });
    }
  };

  useEffect(() => {
    fetchData();
    fetchMetadataFormat();
    handleFetchMetadataForObject();
    if (objectTypes === OBJECT_TYPES.MANIFEST) {
      handleFetchManifest();
    }
    if (objectTypes === OBJECT_TYPES.PROJECT) {
      if (item.userWorkspace) {
        setJsonElementToEditInAdvancedEditor(item.userWorkspace);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, []);

  const handleGetOtpionLabel = (option: { title: string }) => {
    return getOptionLabel ? getOptionLabel(option, searchInput) : '';
  };
  const handleSearchModalEditItem = (query: string) => {
    return searchModalEditItem
      ? searchModalEditItem(query)
      : ([''] as unknown as Promise<string[]>);
  };

  const [saving, setSaving] = useState(false);

  // Closes only once the save succeeded; on failure the form keeps its state.
  const handleSubmit = async () => {
    setSaving(true);
    try {
      await handleUpdateItem();
      HandleOpenModalEdit();
    } catch (error) {
      console.error('Failed to save item', error);
      toast.error((toastItem) => (
        <span>
          {t('editSaveFailed')}
          <Button
            size="small"
            onClick={() => {
              toast.dismiss(toastItem.id);
              handleSubmit();
            }}
          >
            {t('retry')}
          </Button>
        </span>
      ));
    } finally {
      setSaving(false);
    }
  };

  const confirmDuplicate = (itemId: number) => {
    if (duplicateItem) {
      duplicateItem(
        itemId,
        objectTypes === OBJECT_TYPES.PROJECT ? duplicateAnnotations : undefined,
      );
      setOpenDuplicateModal(!openDuplicateModal);
    }
  };

  const handleChangeTab = (_event: SyntheticEvent, newValue: number) => {
    // Leaving the Explore tab drops a card that is not saved.
    requestLeaveExploreCard(() => setTabValue(newValue));
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      const file = event.target.files[0];
      const reader = new FileReader();
      reader.onload = async (e) => {
        if (e.target?.result) {
          try {
            const metadata = JSON.parse(e.target.result as string);
            const labelIndex = metadata.findIndex(
              (item: labelMetadata) => item.term === 'metadataFormatLabel',
            );
            if (labelIndex !== -1) {
              const label = metadata[labelIndex].label;
              const updatedMetadata = metadata.filter(
                (_: any, index: number) => index !== labelIndex,
              );
              const upload = await uploadMetadataFormat(
                label,
                updatedMetadata,
                user.data!.id,
              );
              if (upload?.statusCode === 409) {
                toast.error(t('errorMetadataAlreadyExist'));
              } else if (!upload || upload.statusCode >= 400) {
                // Undefined: the request itself failed (offline).
                toastError(t, {
                  what: t('metadataImportFailed'),
                  error: upload ?? new TypeError('Failed to fetch'),
                });
              }
              await fetchMetadataFormat();
            } else {
              throw new Error('Label field not found in metadata');
            }
          } catch (error) {
            console.error('Failed to parse JSON metadata', error);
            toast.error(t('metadataImportInvalid'), { duration: 10_000 });
          }
        }
      };
      reader.readAsText(file);
    }
  };

  const saveOrReport = async (save: void | Promise<void>) => {
    try {
      await save;
    } catch (error) {
      console.error('Failed to save item', error);
      toast.error(t('editSaveFailed'));
    }
  };

  const handleUpdateAdvancedEditMetadata = async (data: any) => {
    if (objectTypes === OBJECT_TYPES.MANIFEST) {
      const newManifest = {
        manifestId: item.id,
        json: data.newData,
        origin: item.origin! as OBJECT_ORIGIN,
        path: item.path!,
        hash: item.hash!,
      };
      try {
        await updateManifestJson(newManifest);
        setJsonElementToEditInAdvancedEditor(data.newData);
        // The canvas editor shows the new JSON, unless it holds edits.
        canvasEditor.load(data.newData);
      } catch (error) {
        console.error('Failed to save item', error);
        toastManifestSaveError(error, t, t('editSaveFailed'));
      }
    }
    if (objectTypes === OBJECT_TYPES.PROJECT && item.userWorkspace) {
      if (updateItem) {
        await saveOrReport(
          updateItem({
            ...item,
            userWorkspace: data.newData,
          }),
        );
      }
    }
  };

  /** Saves the JSON made by the canvas editor; rejects when it fails. */
  const saveManifestCanvases = async (json: Record<string, unknown>) => {
    await updateManifestJson({
      manifestId: item.id,
      json,
      origin: item.origin! as OBJECT_ORIGIN,
      path: item.path!,
      hash: item.hash!,
    });
    setJsonElementToEditInAdvancedEditor(json as Record<string, string>);
  };

  /** Annotations attached to a canvas, in the projects the user can read. */
  const countCanvasAnnotations = async (canvasId: string) =>
    (await searchAnnotations({ canvases: [canvasId], pageSize: 1 })).total;

  const handleUpdateTemplates = async (updatedTemplates: Template[]) => {
    if (updateItem) {
      await saveOrReport(
        updateItem({
          ...item,
          noteTemplate: updatedTemplates,
        }),
      );
      // Not ideal to have this setState here, but we need to trigger the refresh
      // The best will be updateItem triggering refresh
      setTemplates(updatedTemplates);
    }
  };

  const handleUpdateTags = async (updatedTagList: string[]) => {
    if (updateItem) {
      await saveOrReport(
        updateItem({
          ...item,
          tags: updatedTagList,
        }),
      );
    }
  };

  const isEditable = (m: T): boolean => {
    if (m.mediaTypes !== MEDIA_TYPES.OTHER) return false;
    let ext;

    if (m.url) {
      ext = m.url.split('.').pop()?.toLowerCase();
    } else {
      const url = hostedFileUrl(m);
      ext = url.split('.').pop()?.toLowerCase();
    }
    if (!ext) return false;

    const editableExt = new Set([
      'txt',
      'md',
      'html',
      'htm',
      'xml',
      'json',
      'csv',
    ]);
    return editableExt.has(ext);
  };

  const showAdvancedTab =
    ((objectTypes === OBJECT_TYPES.PROJECT ||
      (objectTypes === OBJECT_TYPES.MANIFEST &&
        item.origin !== OBJECT_ORIGIN.LINK)) &&
      jsonElementToEditInAdvancedEditor) ||
    (objectTypes === OBJECT_TYPES.MEDIA && isEditable(item));

  const deleteContent =
    objectTypes === OBJECT_TYPES.MANIFEST
      ? t('deleteConfirmationManifest')
      : objectTypes === OBJECT_TYPES.MEDIA
        ? t('deleteConfirmationMedia')
        : t('deleteConfirmation', { itemName: itemLabel });

  const handleSaveText = async (newContent: string) => {
    if (handleReplaceItem) {
      // turn edited text into a Blob -> File so reuploadMedia can use it
      const file = new File([newContent], item.path!, {
        type: 'text/plain;charset=utf-8',
      });
      await handleReplaceItem(file, item.id, item.path!, item.hash!);
    }
  };
  return (
    <Grid
      container
      sx={{
        // Full screen on phones: the whole height below the close button.
        height: { xs: 'calc(100dvh - 64px)', sm: '70vh' },
      }}
    >
      <Tabs
        value={tabValue}
        onChange={handleChangeTab}
        aria-label={t('editTabsLabel')}
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        data-testid="edit-tabs"
        sx={{ width: '100%', minHeight: '50px' }}
      >
        <Tab
          label={
            <Tooltip title={t('tab_general_desc')}>
              <span>{t('general')}</span>
            </Tooltip>
          }
          value={0}
          {...a11yProps(0)}
        />

        <Tab
          label={
            <Tooltip title={t('tab_share_desc')}>
              <span>
                {objectTypes != OBJECT_TYPES.GROUP ? t('share') : t('members')}
              </span>
            </Tooltip>
          }
          value={1}
          {...a11yProps(2)}
        />

        {objectTypes !== OBJECT_TYPES.GROUP && (
          <Tab
            label={
              <Tooltip title={t('tab_metadata_desc')}>
                <Badge
                  badgeContent={metadataSuggestions.length}
                  color="warning"
                  data-testid="metadata-suggestion-count"
                >
                  <span>{t('metadata')}</span>
                </Badge>
              </Tooltip>
            }
            value={2}
            {...a11yProps(1)}
          />
        )}

        {objectTypes === OBJECT_TYPES.MANIFEST && (
          <Tab
            label={
              <Tooltip title={t('manifestCanvases.tabDescription')}>
                <span>{t('manifestCanvases.tab')}</span>
              </Tooltip>
            }
            value={CANVASES_TAB}
            {...a11yProps(CANVASES_TAB)}
          />
        )}

        {(objectTypes === OBJECT_TYPES.PROJECT ||
          (objectTypes === OBJECT_TYPES.MANIFEST &&
            item.origin !== OBJECT_ORIGIN.LINK)) &&
          !jsonElementToEditInAdvancedEditor && (
            <Tab
              label={
                <Tooltip title={t('advanced_edit_disabled')}>
                  <span>{t('advancedEdit')}</span>
                </Tooltip>
              }
              value={3}
              {...a11yProps(3)}
              disabled
            />
          )}
        {showAdvancedTab && (
          <Tab
            label={
              <Tooltip title={t('tab_advanced_desc')}>
                <span>{t('advancedEdit')}</span>
              </Tooltip>
            }
            value={3}
            {...a11yProps(3)}
          />
        )}

        {objectTypes === OBJECT_TYPES.PROJECT && (
          <Tab
            label={
              <Tooltip title={t('tab_template_desc')}>
                <span>{t('template')}</span>
              </Tooltip>
            }
            value={4}
            {...a11yProps(4)}
          />
        )}

        {objectTypes === OBJECT_TYPES.PROJECT && (
          <Tab
            label={
              <Tooltip title={t('tab_tags_desc')}>
                <span>{t('tags')}</span>
              </Tooltip>
            }
            value={5}
            {...a11yProps(5)}
          />
        )}

        {objectTypes === OBJECT_TYPES.PROJECT && (
          <Tab
            label={
              <Tooltip title={t('tab_snapshots_desc')}>
                <span>{t('snapshots')}</span>
              </Tooltip>
            }
            value={SNAPSHOTS_TAB}
            {...a11yProps(SNAPSHOTS_TAB)}
          />
        )}

        {showExploreTab && (
          <Tab
            label={
              <Tooltip title={t('exploreTab.tabDescription')}>
                <span>{t('exploreTab.tab')}</span>
              </Tooltip>
            }
            value={EXPLORE_TAB}
            {...a11yProps(EXPLORE_TAB)}
          />
        )}

        {showAssistantTab && (
          <Tab
            label={
              <Tooltip title={t('assistantSettings.tabDescription')}>
                <span>{t('assistantSettings.tab')}</span>
              </Tooltip>
            }
            value={7}
            {...a11yProps(7)}
          />
        )}
      </Tabs>
      <Grid
        container
        sx={{
          flexDirection: 'column',
          justifyContent: 'space-between',
          height: '90%',
          width: '100%',
        }}
      >
        <CustomTabPanel value={tabValue} index={0}>
          <Grid
            container
            spacing={2}
            sx={{
              overflowY: 'auto',
            }}
          >
            <Grid
              sx={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                width: '100%',
                marginTop: '10px',
              }}
              container
            >
              <TextField
                slotProps={{
                  htmlInput: { maxLength: 255 },
                }}
                type="text"
                label={t('title')}
                onChange={handleChangeTitle}
                variant="outlined"
                value={newItemTitle ?? ''}
                fullWidth
              />
              {pendingSuggestion('title') && (
                <AssistantSuggestion
                  suggested={pendingSuggestion('title')!}
                  current={newItemTitle || undefined}
                  onReject={() => settle('title')}
                  onAccept={() => {
                    setNewItemTitle(pendingSuggestion('title')!.slice(0, 255));
                    settle('title');
                  }}
                />
              )}
            </Grid>
            <Grid
              sx={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                minHeight: '50px',
                width: '100%',
              }}
              container
            >
              <TextField
                slotProps={{
                  htmlInput: { maxLength: 255 },
                }}
                type="text"
                label={t('description')}
                onChange={handleChangeDescription}
                variant="outlined"
                value={newItemDescription ?? ''}
                multiline
                fullWidth
              />
              {pendingSuggestion('description') && (
                <AssistantSuggestion
                  suggested={pendingSuggestion('description')!}
                  current={newItemDescription || undefined}
                  onReject={() => settle('description')}
                  onAccept={() => {
                    setNewItemDescription(
                      pendingSuggestion('description')!.slice(0, 255),
                    );
                    settle('description');
                  }}
                />
              )}
            </Grid>
            <Grid
              sx={{
                justifyContent: 'flex-end',
                alignItems: 'center',
                minHeight: '50px',
                width: '100%',
              }}
              container
            >
              <TextField
                slotProps={{
                  htmlInput: { maxLength: 255 },
                }}
                type="text"
                label={t('creator')}
                onChange={handleChangeCreator}
                variant="outlined"
                defaultValue={
                  newItemMetadataCreator
                    ? newItemMetadataCreator
                    : user.data?.name
                }
                multiline
                fullWidth
                disabled
              />
            </Grid>
            <Grid
              sx={{
                justifyContent: 'flex-start',
                alignItems: 'center',
                minHeight: '50px',
                width: '100%',
              }}
              container
            >
              <LocalizationProvider dateAdapter={AdapterDayjs}>
                <DatePicker
                  disabled
                  label={t('createdAt')}
                  onChange={(newValue) => setNewItemDate(newValue)}
                  value={newItemDate}
                />
              </LocalizationProvider>
            </Grid>
            <Grid
              sx={{
                justifyContent: 'flex-end',
                alignItems: 'center',
                minHeight: '50px',
                width: '100%',
              }}
              container
            >
              <TextField
                type="text"
                label={t('thumbnailUrl')}
                slotProps={{
                  htmlInput: { maxLength: 255 },
                }}
                onChange={handleChangeThumbnailUrl}
                variant="outlined"
                defaultValue={
                  thumbnailUrl && isValidUrl(thumbnailUrl)
                    ? thumbnailUrl
                    : undefined
                }
                multiline
                fullWidth
              />
            </Grid>
          </Grid>
        </CustomTabPanel>
        {rights !== ITEM_RIGHTS.READER &&
          listOfItem &&
          setItemToAdd &&
          getOptionLabel !== undefined && (
            <CustomTabPanel value={tabValue} index={1}>
              <Grid
                container
                sx={{
                  height: '100%',
                  overflowY: 'auto',
                }}
              >
                <ItemList
                  getGroupByOption={getGroupByOption}
                  handleAddAccessListItem={handleAddAccessListItem}
                  handleGetOptionLabel={handleGetOtpionLabel}
                  handleSearchModalEditItem={handleSearchModalEditItem}
                  item={item}
                  items={listOfItem}
                  objectTypes={objectTypes!}
                  ownerId={ownerId}
                  removeItem={handleDeleteAccessListItem}
                  searchBarLabel={searchBarLabel}
                  setItemToAdd={setItemToAdd}
                  setSearchInput={setSearchInput}
                >
                  {(accessListItem) => (
                    <Selector
                      rights={
                        item.rights === ITEM_RIGHTS.EDITOR
                          ? [ITEM_RIGHTS.READER, ITEM_RIGHTS.EDITOR]
                          : Object.values(ITEM_RIGHTS)
                      }
                      value={accessListItem.rights!}
                      onChange={handleSelectorChange(accessListItem)}
                    />
                  )}
                </ItemList>
              </Grid>
            </CustomTabPanel>
          )}
        {!isGroups && (
          <CustomTabPanel value={tabValue} index={2}>
            <Grid
              container
              sx={{
                overflowY: 'auto',
                height: '100%',
                width: '100%',
              }}
            >
              {objectTypes === OBJECT_TYPES.MANIFEST && (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ width: '100%' }}
                  data-testid="metadata-storage-hint"
                >
                  {item.origin === OBJECT_ORIGIN.LINK
                    ? t('metadataForm.linkedHint')
                    : t('metadataForm.hostedHint')}
                </Typography>
              )}
              <MetadataSuggestions
                key={`${assistantSuggestions?.key}-${selectedMetadataFormat?.title}`}
                suggestions={metadataSuggestions}
                fields={selectedMetadataFormat?.metadata}
                values={selectedMetadataData}
                onChange={handeUpdateMetadata}
                onIgnore={(label) => settle(`metadata.${label}`)}
              />
              <MetadataForm
                selectedMetadataData={selectedMetadataData}
                item={item}
                handleSetMetadataFormData={handeUpdateMetadata}
                metadataFormats={metadataFormats}
                loading={loading}
                selectedMetadataFormat={selectedMetadataFormat}
                setSelectedMetadataFormat={handleSetSelectedMetadataFormat}
                handleFileChange={handleFileChange}
              />
            </Grid>
          </CustomTabPanel>
        )}
        <CustomTabPanel value={tabValue} index={3}>
          {jsonElementToEditInAdvancedEditor &&
            item.origin !== OBJECT_ORIGIN.LINK && (
              <Grid
                container
                sx={{
                  minHeight: '55px',
                  height: '100%',
                  overflowY: 'auto',
                }}
              >
                <JsonEditorWithControls
                  initialData={jsonElementToEditInAdvancedEditor}
                  onUpdate={handleUpdateAdvancedEditMetadata}
                  {...(objectTypes === OBJECT_TYPES.MANIFEST && {
                    toolbarExtra: (data) => (
                      <Button
                        startIcon={<VisibilityIcon />}
                        disabled={!data || typeof data !== 'object'}
                        onClick={() => setPreviewedManifest(data as object)}
                      >
                        {t('manifestPreview.open')}
                      </Button>
                    ),
                    footer: (data, showPath) => (
                      <ManifestJsonChecks
                        json={data}
                        t={t}
                        onSelectPath={showPath}
                      />
                    ),
                  })}
                />
              </Grid>
            )}

          {objectTypes === OBJECT_TYPES.MEDIA && isEditable(item) && (
            <Grid
              container
              sx={{
                height: '100%',
                overflowY: 'auto',
              }}
            >
              <AdvancedTextEditor
                value={advancedText}
                onChange={setAdvancedText}
                language={getEditorLanguageFromMedia(
                  item.url?.includes('.') ? item.url : hostedFileUrl(item),
                )}
                url={item.url || hostedFileUrl(item)}
                onSave={handleSaveText}
              />
            </Grid>
          )}
        </CustomTabPanel>
        {objectTypes === OBJECT_TYPES.MANIFEST && (
          <CustomTabPanel value={tabValue} index={CANVASES_TAB}>
            <ManifestCanvasesTab
              editor={canvasEditor}
              linked={item.origin === OBJECT_ORIGIN.LINK}
              save={saveManifestCanvases}
              resolveMedia={(media) => resolveCanvasMedia(item.id, media)}
              countAnnotations={countCanvasAnnotations}
              t={t}
            />
          </CustomTabPanel>
        )}
        <CustomTabPanel value={tabValue} index={4}>
          <Grid
            container
            spacing={1}
            sx={{
              flexDirection: 'column',
              minHeight: '55px',
              height: '100%',
              overflowY: 'auto',
            }}
          >
            <Grid sx={{ height: '100%' }}>
              <NoteTemplate
                templates={templates}
                setTemplates={handleUpdateTemplates}
              />
            </Grid>
          </Grid>
        </CustomTabPanel>
        <CustomTabPanel value={tabValue} index={5}>
          <Grid
            container
            sx={{
              minHeight: '55px',
              height: '100%',
              overflowY: 'auto',
            }}
          >
            <Grid sx={{ height: '100%' }}>
              <TagMaker
                project={item as unknown as Project}
                handleUpdateTags={handleUpdateTags}
              />
            </Grid>
          </Grid>
        </CustomTabPanel>
        <CustomTabPanel index={SNAPSHOTS_TAB} value={tabValue}>
          <Grid
            container
            sx={{
              minHeight: '55px',
              height: '100%',
              overflowY: 'auto',
            }}
          >
            <Grid container sx={{ width: '100%', height: '100%' }}>
              <Grid
                container
                spacing={2}
                sx={{ flexDirection: 'column', width: '100%', marginTop: 1 }}
              >
                {objectTypes === OBJECT_TYPES.PROJECT && (
                  <SnapshotFactory fetchItems={fetchItems!} item={item} />
                )}
              </Grid>
            </Grid>
          </Grid>
        </CustomTabPanel>
        {showExploreTab && (
          <CustomTabPanel
            index={EXPLORE_TAB}
            value={tabValue}
            // No Save and Cancel below (20px stay for their empty row).
            sx={{ height: 'calc(100% - 20px)' }}
          >
            <Box sx={{ height: '100%', overflowY: 'auto', pt: 2 }}>
              <ExploreTab
                snapshots={item.snapshots ?? []}
                onListingChange={() => fetchItems?.()}
                onDirtyChange={setExploreCardDirty}
                onGoToSnapshots={() => setTabValue(SNAPSHOTS_TAB)}
              />
            </Box>
          </CustomTabPanel>
        )}
        {showAssistantTab && (
          <CustomTabPanel index={7} value={tabValue}>
            <AssistantSettingsTab
              settings={assistantSettings}
              onChange={setAssistantSettings}
              disabled={
                rights !== ITEM_RIGHTS.ADMIN && rights !== ITEM_RIGHTS.EDITOR
              }
            />
          </CustomTabPanel>
        )}
        {(rights === ITEM_RIGHTS.ADMIN || rights === ITEM_RIGHTS.EDITOR) && (
          <Grid
            container
            sx={{
              justifyContent: 'space-between',
              alignItems: 'center',
              flexDirection: 'row',
              height: '20px',
              padding: 0,
              margin: 0,
            }}
          >
            <Grid
              container
              sx={{ flexDirection: 'row' }}
              spacing={1}
              columns={4}
            >
              <Grid>
                {rights === ITEM_RIGHTS.ADMIN && tabValue === 0 && (
                  <Tooltip
                    title={t('deleteObject', {
                      object: t(`objectNames.${objectTypes}`),
                    })}
                  >
                    <Button
                      color="error"
                      onClick={
                        // A deleted media can be restored (Undo toast): no
                        // confirmation. Other objects are deleted for good.
                        objectTypes === OBJECT_TYPES.MEDIA
                          ? () => deleteItem?.(item.id)
                          : handleConfirmDeleteItemModal
                      }
                      variant="contained"
                    >
                      {t('delete')}
                    </Button>
                  </Tooltip>
                )}
              </Grid>
              <Grid>
                {rights === ITEM_RIGHTS.ADMIN &&
                  tabValue === 0 &&
                  objectTypes === OBJECT_TYPES.MEDIA && (
                    <Tooltip
                      title={t('replaceObjectTooltip', {
                        object: t(`objectNames.${objectTypes}`),
                      })}
                    >
                      <Button
                        color="error"
                        onClick={handleReplaceModal}
                        variant="contained"
                      >
                        {t('replace')}
                      </Button>
                    </Tooltip>
                  )}
              </Grid>
              <Grid>
                {(rights === ITEM_RIGHTS.ADMIN ||
                  rights === ITEM_RIGHTS.EDITOR) &&
                  tabValue === 0 &&
                  duplicateItem && (
                    <Tooltip title={t('duplicate')}>
                      <Button
                        color="primary"
                        onClick={handleDuplicateModal}
                        variant="contained"
                      >
                        {t('duplicateMAJ')}
                      </Button>
                    </Tooltip>
                  )}
              </Grid>
            </Grid>
            {/* These tabs save on their own. */}
            {![3, CANVASES_TAB, EXPLORE_TAB].includes(tabValue) && (
              <Grid
                container
                sx={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                }}
                spacing={1}
                columns={6}
              >
                <Grid>
                  <Button
                    variant="contained"
                    type="button"
                    onClick={HandleOpenModalEdit}
                  >
                    <CancelIcon />
                    {t('cancel')}
                  </Button>
                </Grid>
                <Grid>
                  <Button
                    variant="contained"
                    type="submit"
                    onClick={handleSubmit}
                    disabled={saving}
                  >
                    <SaveIcon />
                    {t('saveMAJ')}
                  </Button>
                </Grid>
              </Grid>
            )}
          </Grid>
        )}
      </Grid>
      {objectTypes === OBJECT_TYPES.MANIFEST && (
        <ManifestPreviewDialog
          manifest={previewedManifest}
          onClose={() => setPreviewedManifest(null)}
          t={t}
        />
      )}
      {exploreCardDialog}
      {openDeleteModal && (
        <MMUModal
          width={400}
          openModal={openDeleteModal}
          setOpenModal={handleConfirmDeleteItemModal}
        >
          <ModalConfirmDelete
            deleteItem={deleteItem}
            itemId={item.id}
            content={deleteContent}
            buttonLabel={t('deleteDefinitely')}
          />
        </MMUModal>
      )}
      {openDuplicateModal && (
        <MMUModal
          width={400}
          openModal={openDuplicateModal}
          setOpenModal={handleConfirmDuplicateItem}
        >
          <Grid>
            <Typography>
              {t('areYouSureDuplicate')} <b>{itemLabel}</b> ?
            </Typography>
            {objectTypes === OBJECT_TYPES.PROJECT && (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={duplicateAnnotations}
                    onChange={(event) =>
                      setDuplicateAnnotations(event.target.checked)
                    }
                  />
                }
                label={t('duplicateWithAnnotations')}
              />
            )}
            <Button onClick={() => confirmDuplicate(item.id)}>
              {t('yes')}
            </Button>
            <Button onClick={() => setOpenDuplicateModal(!openDuplicateModal)}>
              {t('no')}
            </Button>
          </Grid>
        </MMUModal>
      )}
      {openReplaceModal && handleReplaceItem && (
        <MMUModal
          width={400}
          openModal={openReplaceModal}
          setOpenModal={setOpenReplaceModal}
        >
          <ReplaceModalContent
            handleReplaceItem={handleReplaceItem}
            itemId={item.id}
            itemName={item.title!}
            hash={item.hash!}
            setOpenReplaceModal={setOpenReplaceModal}
          />
        </MMUModal>
      )}
    </Grid>
  );
};
