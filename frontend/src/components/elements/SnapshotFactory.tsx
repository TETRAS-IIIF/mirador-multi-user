import {
  Alert,
  Button,
  Grid,
  List,
  ListItem,
  ListItemText,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { ShareLink } from './shareLink.tsx';
import { Snapshot } from '../../features/projects/types/types.ts';
import { useTranslation } from 'react-i18next';
import { generateSnapshot } from '../../features/projects/api/snapshot/generateProjectSnapShot.ts';
import { deleteSnapshot } from '../../features/projects/api/snapshot/deleteSnapshot.ts';
import { updateSnapshot } from '../../features/projects/api/snapshot/updateSnapshot.ts';
import toast from 'react-hot-toast';
import { errorStatus } from '../../utils/errorMessage.ts';
import { toastError } from '../../utils/toastError.tsx';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';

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
  const { t, i18n } = useTranslation();
  const { publishAllowed } = usePublishSettings();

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
        {publishAllowed ? (
          <ShareLink
            handleCreateSnapshot={handleCreateSnapshot}
            handleDeleteSnapshot={handleDeleteSnapshot!}
            itemId={item.id}
            snapShots={item.snapshots ? item.snapshots : []}
            updateSnapshot={UpdateSnapshot!}
          />
        ) : (
          // Publishing is off: no new snapshot, no link or embed code to
          // share; existing snapshots can still be deleted.
          <>
            <Alert severity="info">{t('publishing_disabled_snapshots')}</Alert>
            <List>
              {(item.snapshots ?? []).map((snapshot) => (
                <ListItem
                  key={snapshot.id}
                  secondaryAction={
                    <Button
                      color="error"
                      variant="contained"
                      onClick={() => handleDeleteSnapshot(snapshot.id, item.id)}
                    >
                      {t('delete')}
                    </Button>
                  }
                >
                  <ListItemText
                    primary={snapshot.title}
                    secondary={dayjs(snapshot.updated_at)
                      .locale(i18n.language)
                      .format('LLLL')}
                  />
                </ListItem>
              ))}
            </List>
          </>
        )}
      </Grid>
    </Grid>
  );
};
