import { Chip } from '@mui/material';
import CircleIcon from '@mui/icons-material/Circle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import BlockIcon from '@mui/icons-material/Block';
import { useTranslation } from 'react-i18next';
import { SnapshotStatus } from './snapshotUtils.ts';

const LOOK = {
  linkOnly: {
    label: 'explore_linkOnly',
    color: 'default',
    icon: <RadioButtonUncheckedIcon />,
  },
  listed: {
    label: 'explore_listed',
    color: 'success',
    icon: <CircleIcon />,
  },
  takenDown: {
    label: 'snapshotTab.takenDown',
    color: 'error',
    icon: <BlockIcon />,
  },
} as const;

/** "Link only", "Listed in Explore" or "Taken down by an admin". */
export const SnapshotStatusChip = ({ status }: { status: SnapshotStatus }) => {
  const { t } = useTranslation();
  const look = LOOK[status];
  return (
    <Chip
      size="small"
      variant={status === 'linkOnly' ? 'outlined' : 'filled'}
      color={look.color}
      icon={look.icon}
      label={t(look.label)}
      data-testid="snapshot-status"
      sx={{ '& .MuiChip-icon': { fontSize: 14 }, maxWidth: '100%' }}
    />
  );
};
