import { Grid, Typography } from '@mui/material';
import { ShareLink } from './shareLink.tsx';
import { Snapshot } from '../../features/projects/types/types.ts';
import { useTranslation } from 'react-i18next';
import { generateSnapshot } from '../../features/projects/api/snapshot/generateProjectSnapShot.ts';
import { deleteSnapshot } from '../../features/projects/api/snapshot/deleteSnapshot.ts';
import { updateSnapshot } from '../../features/projects/api/snapshot/updateSnapshot.ts';
import toast from 'react-hot-toast';
import { errorStatus } from '../../utils/errorMessage.ts';
import { toastError } from '../../utils/toastError.tsx';

interface ISnapshotFactoryProps<T> {
  item: T;
  fetchItems: () => void;
}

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

  const handleDeleteSnapshot = async (
    snapshotId: number,
    projectId: number,
  ) => {
    try {
      await deleteSnapshot({ snapshotId: snapshotId, projectId: projectId });
    } catch (error) {
      toastError(t, {
        what: t('snapshotDeleteFailed'),
        error,
        retry: () => handleDeleteSnapshot(snapshotId, projectId),
      });
    }
    fetchItems();
  };

  const UpdateSnapshot = async (
    title: string,
    projectId: number,
    snapshotId: number,
  ) => {
    try {
      await updateSnapshot({
        title: title,
        snapshotId: snapshotId,
        projectId: projectId,
      });
      toast.success(t('snapshotUpdated'));
    } catch (error) {
      toastError(t, {
        what: t('snapshotRenameFailed'),
        error,
        inputKept: true,
        retry: () => UpdateSnapshot(title, projectId, snapshotId),
      });
      return;
    }
    fetchItems();
  };
  return (
    <Grid
      container
      spacing={1}
      sx={{
        alignItems: 'center',
        flexDirection: 'column',
        padding: 0,
        margin: 0,
      }}
    >
      <Grid
        container
        sx={{
          width: '100%',
          padding: 0,
          margin: 0,
        }}
        spacing={1}
      >
        <Grid>
          <Typography variant="h5">{t('snapshot')}</Typography>
        </Grid>
      </Grid>
      <Grid
        sx={{
          width: '100%',
          margin: 0,
          padding: 0,
        }}
      >
        <ShareLink
          handleCreateSnapshot={handleCreateSnapshot}
          handleDeleteSnapshot={handleDeleteSnapshot!}
          itemId={item.id}
          snapShots={item.snapshots ? item.snapshots : []}
          updateSnapshot={UpdateSnapshot!}
        />
      </Grid>
    </Grid>
  );
};
