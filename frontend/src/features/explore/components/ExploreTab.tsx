import { useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Snapshot } from '../../projects/types/types.ts';
import { SnapshotStatusChip } from '../../projects/components/snapshots/SnapshotStatusChip.tsx';
import {
  newestFirst,
  snapshotDate,
  snapshotStatus,
} from '../../projects/components/snapshots/snapshotUtils.ts';
import { useDiscardConfirm } from '../../../utils/customHooks/useUnsavedChangesGuard.tsx';
import { SnapshotCardEditor } from './SnapshotCardEditor.tsx';

/**
 * The snapshot shown first: the newest one listed in Explore, else the newest
 * one that can be listed. `sorted` is newest first.
 */
const firstShown = (sorted: Snapshot[]): Snapshot | undefined =>
  sorted.find((s) => snapshotStatus(s, true) === 'listed') ??
  sorted.find((s) => snapshotStatus(s, true) !== 'takenDown') ??
  sorted[0];

interface ExploreTabProps {
  snapshots: Snapshot[];
  /** A snapshot was listed or unlisted: reload the project's snapshots. */
  onListingChange: () => void;
  /** The card holds edits that are not saved yet, or no longer does. */
  onDirtyChange: (dirty: boolean) => void;
  /** Opens the Snapshots tab, to publish a first snapshot. */
  onGoToSnapshots: () => void;
}

/**
 * The Explore tab of the project dialog: pick one of the project's snapshots,
 * then list it in Explore or not, and edit its card. Only shown while Explore
 * is on.
 */
export const ExploreTab = ({
  snapshots,
  onListingChange,
  onDirtyChange,
  onGoToSnapshots,
}: ExploreTabProps) => {
  const { t, i18n } = useTranslation();
  const sorted = useMemo(() => newestFirst(snapshots), [snapshots]);
  // Kept once chosen: listing another snapshot must not change the selection.
  const [selectedId, setSelectedId] = useState(() => firstShown(sorted)?.id);
  const selected =
    sorted.find((s) => s.id === selectedId) ?? firstShown(sorted);
  const [dirty, setDirty] = useState(false);
  const { requestClose: requestSwitch, confirmDialog } =
    useDiscardConfirm(dirty);

  const handleDirtyChange = (next: boolean) => {
    setDirty(next);
    onDirtyChange(next);
  };

  /** Date, time and author: snapshots often share the same title. */
  const details = (snapshot: Snapshot) => {
    const date = snapshotDate(snapshot);
    return [
      date ? dayjs(date).locale(i18n.language).format('LLL') : null,
      snapshot.creator,
    ]
      .filter(Boolean)
      .join(' · ');
  };

  if (!selected) {
    return (
      <Stack
        spacing={2}
        sx={{ alignItems: 'center', textAlign: 'center', py: 4 }}
        data-testid="explore-empty"
      >
        <Typography variant="subtitle1" component="p">
          {t('snapshotTab.emptyTitle')}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ maxWidth: 420 }}
        >
          {t('exploreTab.emptyText')}
        </Typography>
        <Button variant="contained" onClick={onGoToSnapshots}>
          {t('exploreTab.goToSnapshots')}
        </Button>
      </Stack>
    );
  }

  const takenDown = selected.moderation === 'taken_down';

  return (
    <Stack
      spacing={2}
      sx={{ width: '100%', minWidth: 0 }}
      data-testid="explore-tab"
    >
      <Autocomplete
        fullWidth
        disableClearable
        options={sorted}
        value={selected}
        onChange={(_event, snapshot) => {
          if (snapshot.id === selected.id) return;
          requestSwitch(() => setSelectedId(snapshot.id));
        }}
        getOptionKey={(snapshot) => snapshot.id}
        getOptionLabel={(snapshot) => snapshot.title}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        noOptionsText={t('snapshotTab.noMatch')}
        renderOption={({ key, ...props }, snapshot) => (
          <Box component="li" key={key} {...props}>
            <Stack
              direction="row"
              spacing={1}
              useFlexGap
              sx={{
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                width: '100%',
                minWidth: 0,
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body1" sx={{ overflowWrap: 'anywhere' }}>
                  {snapshot.title}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {details(snapshot)}
                </Typography>
              </Box>
              <SnapshotStatusChip status={snapshotStatus(snapshot, true)} />
            </Stack>
          </Box>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            label={t('exploreTab.snapshot')}
            helperText={details(selected)}
          />
        )}
      />
      {takenDown && (
        <Alert severity="error">{t('snapshotTab.takenDownMessage')}</Alert>
      )}
      <SnapshotCardEditor
        // A new form for each snapshot: nothing typed carries over.
        key={selected.id}
        snapshotId={selected.id}
        listingLocked={takenDown}
        onListingChange={onListingChange}
        onDirtyChange={handleDirtyChange}
      />
      {confirmDialog}
    </Stack>
  );
};
