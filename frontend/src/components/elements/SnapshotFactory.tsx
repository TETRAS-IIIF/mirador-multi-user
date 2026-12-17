import { useState } from 'react';
import { Alert, Stack, Typography } from '@mui/material';
import { Snapshot } from '../../features/projects/types/types.ts';
import { useTranslation } from 'react-i18next';
import { generateSnapshot } from '../../features/projects/api/snapshot/generateProjectSnapShot.ts';
import { deleteSnapshot } from '../../features/projects/api/snapshot/deleteSnapshot.ts';
import { updateSnapshot } from '../../features/projects/api/snapshot/updateSnapshot.ts';
import { republishSnapshot } from '../../features/projects/api/snapshot/republishSnapshot.ts';
import toast from 'react-hot-toast';
import { errorStatus } from '../../utils/errorMessage.ts';
import { toastError } from '../../utils/toastError.tsx';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';
import {
  PublishSnapshotButton,
  SnapshotCards,
} from '../../features/projects/components/snapshots/SnapshotCards.tsx';
import { SnapshotDetails } from '../../features/projects/components/snapshots/SnapshotDetails.tsx';
import {
  DeleteSnapshotDialog,
  RenameSnapshotDialog,
  RepublishSnapshotDialog,
} from '../../features/projects/components/snapshots/SnapshotDialogs.tsx';
import { UpdateFromProjectButton } from '../../features/projects/components/snapshots/UpdateFromProjectButton.tsx';
import {
  copyText,
  snapshotUrl,
} from '../../features/projects/components/snapshots/snapshotUtils.ts';

interface ISnapshotFactoryProps<T> {
  item: T;
  fetchItems: () => void;
}

/**
 * The Snapshots tab of the project dialog: the list of cards, or one
 * snapshot's details in its place. Holds the calls to the backend.
 */
export const SnapshotFactory = <
  T extends {
    id: number;
    snapshots?: Snapshot[];
    ownerId?: number;
    personalOwnerGroupId?: number;
  },
>({
  item,
  fetchItems,
}: ISnapshotFactoryProps<T>) => {
  const { t } = useTranslation();
  const { publishAllowed, exploreEnabled } = usePublishSettings();
  const snapshots = item.snapshots ?? [];
  const [opened, setOpened] = useState<{ id: number; focus?: 'embed' } | null>(
    null,
  );
  const [renaming, setRenaming] = useState<Snapshot | null>(null);
  const [deleting, setDeleting] = useState<Snapshot | null>(null);
  const [republishing, setRepublishing] = useState<Snapshot | null>(null);
  const [republishBusy, setRepublishBusy] = useState(false);
  // Publishing off: no details to show (no link, no embed code).
  const openedSnapshot = publishAllowed
    ? snapshots.find((s) => s.id === opened?.id)
    : undefined;

  const handleCreateSnapshot = async () => {
    try {
      await generateSnapshot({
        title: t('new_snapshot'),
        projectId: item.id,
      });
    } catch (error) {
      if (errorStatus(error) === 400) {
        // The project has no saved workspace yet.
        toast.error(t('Error_generate_snapshot'));
      } else if (errorStatus(error) === 413) {
        // Over SNAPSHOT_MAX_SIZE_MB: retrying would fail the same way.
        toast.error(t('snapshotPublic_tooLarge'));
      } else {
        toastError(t, {
          what: t('snapshotCreateFailed'),
          error,
          retry: handleCreateSnapshot,
        });
      }
    }
    fetchItems();
  };

  const handleDeleteSnapshot = async (snapshotId: number) => {
    try {
      await deleteSnapshot({ snapshotId, projectId: item.id });
      setOpened((current) => (current?.id === snapshotId ? null : current));
    } catch (error) {
      toastError(t, {
        what: t('snapshotDeleteFailed'),
        error,
        retry: () => handleDeleteSnapshot(snapshotId),
      });
    }
    fetchItems();
  };

  /** Resolves to true once renamed. */
  const handleRenameSnapshot = async (
    title: string,
    snapshotId: number,
  ): Promise<boolean> => {
    try {
      await updateSnapshot({
        title,
        snapshotId,
        projectId: item.id,
      });
      toast.success(t('snapshotUpdated'));
    } catch (error) {
      // The rename dialog stays open with the new title: reloading the list
      // would not lose it, but there is nothing new to show.
      toastError(t, {
        what: t('snapshotRenameFailed'),
        error,
        inputKept: true,
      });
      return false;
    }
    fetchItems();
    return true;
  };

  /** Replaces the snapshot's content with the project as it is now. */
  const handleRepublishSnapshot = async (snapshotId: number) => {
    setRepublishBusy(true);
    try {
      await republishSnapshot({ snapshotId, projectId: item.id });
      toast.success(t('snapshotTab.republished'));
    } catch (error) {
      const status = errorStatus(error);
      if (status === 400) {
        // The project has no saved workspace.
        toast.error(t('Error_generate_snapshot'));
      } else if (status === 413) {
        // Over SNAPSHOT_MAX_SIZE_MB: retrying would fail the same way.
        toast.error(t('snapshotPublic_tooLarge'));
      } else if (status === 409) {
        // An admin took it down meanwhile.
        toast.error(t('snapshotTab.republishTakenDown'));
      } else if (status === 403) {
        // No rights on the project, or publishing turned off meanwhile.
        toast.error(t('snapshotTab.republishForbidden'));
      } else {
        toastError(t, {
          what: t('snapshotTab.republishFailed'),
          error,
          retry: () => handleRepublishSnapshot(snapshotId),
        });
      }
    } finally {
      setRepublishBusy(false);
    }
    fetchItems();
  };

  const dialogs = (
    <>
      <RenameSnapshotDialog
        title={renaming?.title ?? null}
        onCancel={() => setRenaming(null)}
        onRename={async (title) => {
          if (!renaming) return false;
          const done = await handleRenameSnapshot(title, renaming.id);
          if (done) setRenaming(null);
          return done;
        }}
      />
      <DeleteSnapshotDialog
        title={deleting?.title ?? null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          setDeleting(null);
          void handleDeleteSnapshot(deleting.id);
        }}
      />
      <RepublishSnapshotDialog
        title={republishing?.title ?? null}
        onCancel={() => setRepublishing(null)}
        onConfirm={() => {
          if (!republishing) return;
          setRepublishing(null);
          void handleRepublishSnapshot(republishing.id);
        }}
      />
    </>
  );

  if (openedSnapshot) {
    return (
      <>
        <SnapshotDetails
          snapshot={openedSnapshot}
          exploreEnabled={exploreEnabled}
          focus={opened?.focus}
          onBack={() => setOpened(null)}
          onRename={() => setRenaming(openedSnapshot)}
          onDelete={() => setDeleting(openedSnapshot)}
          headerActions={
            // Only reached with publishing on (no details otherwise).
            publishAllowed && (
              <UpdateFromProjectButton
                snapshot={openedSnapshot}
                busy={republishBusy}
                onClick={() => setRepublishing(openedSnapshot)}
              />
            )
          }
        />
        {dialogs}
      </>
    );
  }

  return (
    <Stack spacing={2} sx={{ width: '100%', minWidth: 0 }}>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
        }}
      >
        <Typography variant="h5" component="h2">
          {t('snapshots')}
        </Typography>
        {publishAllowed && snapshots.length > 0 && (
          <PublishSnapshotButton onCreate={handleCreateSnapshot} />
        )}
      </Stack>
      {!publishAllowed && (
        // Publishing is off: no new snapshot, no link or embed code to
        // share; existing snapshots can still be deleted.
        <Alert severity="info">{t('publishing_disabled_snapshots')}</Alert>
      )}
      <SnapshotCards
        snapshots={snapshots}
        publishAllowed={publishAllowed}
        exploreEnabled={exploreEnabled}
        onCreate={handleCreateSnapshot}
        onOpen={(snapshot, focus) => setOpened({ id: snapshot.id, focus })}
        onCopyLink={(snapshot) =>
          copyText(
            snapshotUrl(snapshot.hash),
            t('toastSuccessSnapshot'),
            t('snapshotTab.copyFailed'),
          )
        }
        onRename={setRenaming}
        onDelete={setDeleting}
      />
      {dialogs}
    </Stack>
  );
};
