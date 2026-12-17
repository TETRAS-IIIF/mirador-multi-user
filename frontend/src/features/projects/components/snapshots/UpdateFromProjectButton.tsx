import { Button, Tooltip } from '@mui/material';
import SyncIcon from '@mui/icons-material/Sync';
import { useTranslation } from 'react-i18next';
import { Snapshot } from '../../types/types.ts';

interface UpdateFromProjectButtonProps {
  snapshot: Pick<Snapshot, 'moderation'>;
  /** An update is running: the button waits for it. */
  busy?: boolean;
  onClick: () => void;
}

/**
 * "Update from project", in the snapshot details header. Disabled for a
 * snapshot an admin took down, with the reason in a tooltip that keyboard
 * users reach too.
 */
export const UpdateFromProjectButton = ({
  snapshot,
  busy = false,
  onClick,
}: UpdateFromProjectButtonProps) => {
  const { t } = useTranslation();
  const takenDown = snapshot.moderation === 'taken_down';
  const button = (
    <Button
      size="small"
      startIcon={<SyncIcon />}
      onClick={onClick}
      disabled={takenDown || busy}
      aria-busy={busy || undefined}
      data-testid="snapshot-republish"
    >
      {t('snapshotTab.republish')}
    </Button>
  );
  if (!takenDown) return button;
  return (
    <Tooltip title={t('snapshotTab.republishTakenDown')}>
      {/* A disabled button gets no events: the span carries the tooltip. */}
      <span tabIndex={0} data-testid="snapshot-republish-disabled">
        {button}
      </span>
    </Tooltip>
  );
};
