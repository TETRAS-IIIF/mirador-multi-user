import { ChangeEvent, useCallback, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { createMedia } from '../api/createMedia.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { Media } from '../types/types.ts';
import { useAdminSettings } from '../../../utils/customHooks/useAdminSettings.ts';
import { getSettingValue, SettingKeys } from '../../../utils/utils.ts';
import {
  splitFilesForUpload,
  UploadRejection,
  uploadFilesSequentially,
} from '../utils/uploadMedias.ts';
import { folderNameOf } from '../utils/collectDroppedFiles.ts';

interface UseUploadMediasParams {
  userId: number;
  userPersonalGroup: UserGroup;
  /** Called once, after the whole batch. */
  onUploaded: () => void;
  /** Called with the media created, in upload order (file inputs too). */
  onCreated?: (media: Media[]) => void;
}

/** The media in the upload answer (the media's link to the user's group). */
const createdMedia = (answer: unknown): Media | null => {
  const value = (answer as { media?: Media } | null)?.media ?? answer;
  return value && typeof value === 'object' && 'id' in value
    ? (value as Media)
    : null;
};

/**
 * Uploads several files as media, one after the other, with one progress
 * toast and one summary. Shared by the Media page and the project side panel.
 * A file from an uploaded folder gets the folder's name as a tag.
 */
export const useUploadMedias = ({
  userId,
  userPersonalGroup,
  onUploaded,
  onCreated,
}: UseUploadMediasParams) => {
  const { t } = useTranslation();
  const { data: settings } = useAdminSettings();
  const [isUploading, setIsUploading] = useState(false);
  // A ref as well as state: two drops in the same tick must not both start.
  const uploadingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const maxSizeMb = Number(
    getSettingValue(SettingKeys.MAX_UPLOAD_SIZE, settings),
  );

  const reasonLabel = useCallback(
    (rejection: UploadRejection) => {
      switch (rejection.reason) {
        case 'unsupported':
          return t('uploadReasonUnsupported');
        case 'tooLarge':
          return Number.isFinite(maxSizeMb) && maxSizeMb > 0
            ? t('fileTooLarge', { maxSize: maxSizeMb })
            : t('mediaTooLarge');
        case 'imageTooLarge':
          return t('uploadReasonImageTooLarge');
        case 'unreadableImage':
          return t('uploadReasonUnreadableImage');
        case 'plan':
          return t('uploadReasonPlan');
        default:
          return t('uploadReasonServer');
      }
    },
    [maxSizeMb, t],
  );

  /** Uploads the files; resolves with the media created. */
  const uploadFiles = useCallback(
    async (files: File[]): Promise<Media[]> => {
      if (uploadingRef.current) {
        toast.error(t('uploadInProgress'));
        return [];
      }
      const { accepted, rejected: rejectedBefore } = splitFilesForUpload(
        files,
        maxSizeMb,
      );
      if (accepted.length === 0 && rejectedBefore.length === 0) {
        toast.error(t('noFileToUpload'));
        return [];
      }

      uploadingRef.current = true;
      setIsUploading(true);
      const toastId = toast.loading(
        t('uploadProgress', { done: 0, total: accepted.length }),
      );
      try {
        const {
          uploaded,
          rejected: rejectedByServer,
          results,
        } = await uploadFilesSequentially(
          accepted,
          (file) => {
            const folder = folderNameOf(file);
            return createMedia({
              idCreator: userId,
              user_group: userPersonalGroup,
              file,
              ...(folder ? { tags: [folder] } : {}),
            });
          },
          (done, total) =>
            toast.loading(
              t('uploadProgress', {
                done: Math.min(done + 1, total),
                total,
              }),
              { id: toastId },
            ),
        );
        const rejected = [...rejectedBefore, ...rejectedByServer];

        if (rejected.length === 0) {
          toast.success(t('uploadSummarySuccess', { count: uploaded }), {
            id: toastId,
          });
        } else {
          toast.error(
            <div>
              {uploaded > 0 && (
                <div>{t('uploadSummarySuccess', { count: uploaded })}</div>
              )}
              <div>{t('uploadSummaryFailed', { count: rejected.length })}</div>
              <ul style={{ margin: 0, paddingLeft: 16 }}>
                {rejected.map((rejection, index) => (
                  <li key={`${rejection.name}-${index}`}>
                    {rejection.name}: {reasonLabel(rejection)}
                  </li>
                ))}
              </ul>
            </div>,
            { id: toastId, duration: 10_000 },
          );
        }
        if (uploaded > 0) onUploaded();
        const created = results
          .map(createdMedia)
          .filter((media): media is Media => media !== null);
        if (created.length > 0) onCreated?.(created);
        return created;
      } finally {
        uploadingRef.current = false;
        setIsUploading(false);
      }
    },
    [
      maxSizeMb,
      onCreated,
      onUploaded,
      reasonLabel,
      t,
      userId,
      userPersonalGroup,
    ],
  );

  /** onChange handler for both hidden inputs (files and folder). */
  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      // Reset so that picking the same files again fires onChange again.
      event.target.value = '';
      if (files.length > 0) void uploadFiles(files);
    },
    [uploadFiles],
  );

  /** Ref for the folder input: turns on the browser's folder picker. */
  const setFolderInput = useCallback((input: HTMLInputElement | null) => {
    folderInputRef.current = input;
    input?.setAttribute('webkitdirectory', '');
  }, []);

  const openFilePicker = useCallback(() => {
    if (uploadingRef.current) {
      toast.error(t('uploadInProgress'));
      return;
    }
    fileInputRef.current?.click();
  }, [t]);

  const openFolderPicker = useCallback(() => {
    if (uploadingRef.current) {
      toast.error(t('uploadInProgress'));
      return;
    }
    folderInputRef.current?.click();
  }, [t]);

  return {
    uploadFiles,
    isUploading,
    openFilePicker,
    openFolderPicker,
    fileInputProps: {
      ref: fileInputRef,
      type: 'file',
      multiple: true,
      onChange: handleInputChange,
      'data-testid': 'media-file-input',
    },
    folderInputProps: {
      ref: setFolderInput,
      type: 'file',
      multiple: true,
      onChange: handleInputChange,
      'data-testid': 'media-folder-input',
    },
  };
};
