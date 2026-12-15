import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardActionArea,
  CardActions,
  CardContent,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import CodeIcon from '@mui/icons-material/Code';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Snapshot } from '../../types/types.ts';
import { PaginationControls } from '../../../../components/elements/Pagination.tsx';
import { SnapshotStatusChip } from './SnapshotStatusChip.tsx';
import {
  FILTER_FROM,
  newestFirst,
  PAGE_SIZE,
  snapshotDate,
  snapshotStatus,
  snapshotUrl,
} from './snapshotUtils.ts';

interface SnapshotCardsProps {
  snapshots: Snapshot[];
  /** Off: no creation, no link, and the ⋯ menu keeps only Delete. */
  publishAllowed: boolean;
  exploreEnabled: boolean;
  onCreate: () => void;
  /** Opens the details; `embed` scrolls to the embed code. */
  onOpen: (snapshot: Snapshot, focus?: 'embed') => void;
  onCopyLink: (snapshot: Snapshot) => void;
  onRename: (snapshot: Snapshot) => void;
  onDelete: (snapshot: Snapshot) => void;
}

/** The "Publish a snapshot" button. */
export const PublishSnapshotButton = ({
  onCreate,
}: {
  onCreate: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Button variant="contained" startIcon={<AddIcon />} onClick={onCreate}>
      {t('snapshotTab.publish')}
    </Button>
  );
};

/** The snapshots of a project, one card each, newest first. */
export const SnapshotCards = ({
  snapshots,
  publishAllowed,
  exploreEnabled,
  onCreate,
  onOpen,
  onCopyLink,
  onRename,
  onDelete,
}: SnapshotCardsProps) => {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);

  const showFilter = snapshots.length > FILTER_FROM;
  const shown = useMemo(() => {
    const needle = showFilter ? filter.trim().toLowerCase() : '';
    return newestFirst(snapshots).filter(
      (s) =>
        !needle ||
        s.title.toLowerCase().includes(needle) ||
        (s.creator ?? '').toLowerCase().includes(needle),
    );
  }, [snapshots, filter, showFilter]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));

  // Back to a page that exists after a filter or a delete.
  useEffect(() => {
    if (page > pages) setPage(pages);
  }, [page, pages]);

  if (snapshots.length === 0) {
    return (
      <Stack
        spacing={2}
        sx={{ alignItems: 'center', textAlign: 'center', py: 4 }}
        data-testid="snapshots-empty"
      >
        <Typography variant="subtitle1" component="p">
          {t('snapshotTab.emptyTitle')}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ maxWidth: 420 }}
        >
          {t('snapshotTab.emptyText')}
        </Typography>
        {publishAllowed && <PublishSnapshotButton onCreate={onCreate} />}
      </Stack>
    );
  }

  return (
    <Stack spacing={2} sx={{ width: '100%', minWidth: 0 }}>
      {publishAllowed && (
        <Typography variant="body2" color="text.secondary">
          {t('snapshotTab.intro')}
        </Typography>
      )}
      {showFilter && (
        <TextField
          size="small"
          fullWidth
          label={t('filter_snapshots')}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(1);
          }}
          slotProps={{ htmlInput: { maxLength: 255 } }}
        />
      )}
      {shown.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          {t('snapshotTab.noMatch')}
        </Typography>
      )}
      <Stack spacing={1} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
        {shown
          .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
          .map((snapshot) => (
            <li key={snapshot.id}>
              <SnapshotCard
                snapshot={snapshot}
                publishAllowed={publishAllowed}
                exploreEnabled={exploreEnabled}
                onOpen={onOpen}
                onCopyLink={onCopyLink}
                onRename={onRename}
                onDelete={onDelete}
              />
            </li>
          ))}
      </Stack>
      {shown.length > PAGE_SIZE && (
        <PaginationControls
          currentPage={page}
          totalPages={pages}
          onPageChange={setPage}
        />
      )}
    </Stack>
  );
};

/**
 * One line, cut with an ellipsis. Not `noWrap`: an unbreakable line would set
 * the minimum width of the dialog's tab panel and push it off a phone screen.
 */
const oneLine = {
  minWidth: 0,
  overflow: 'hidden',
  overflowWrap: 'anywhere',
  display: '-webkit-box',
  WebkitLineClamp: 1,
  WebkitBoxOrient: 'vertical',
} as const;

type SnapshotCardProps = Omit<SnapshotCardsProps, 'snapshots' | 'onCreate'> & {
  snapshot: Snapshot;
};

const SnapshotCard = ({
  snapshot,
  publishAllowed,
  exploreEnabled,
  onOpen,
  onCopyLink,
  onRename,
  onDelete,
}: SnapshotCardProps) => {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const status = snapshotStatus(snapshot, exploreEnabled);
  const date = snapshotDate(snapshot);
  const meta = [
    date ? dayjs(date).locale(i18n.language).format('LL') : null,
    snapshot.creator,
  ]
    .filter(Boolean)
    .join(' · ');
  const menuId = `snapshot-menu-${snapshot.id}`;

  const closeThen = (action: () => void) => () => {
    setMenuAnchor(null);
    action();
  };

  const summary = (
    <CardContent sx={{ pb: 1, minWidth: 0 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={{ xs: 0.5, sm: 1 }}
        sx={{ alignItems: { sm: 'center' }, minWidth: 0 }}
      >
        <Typography
          variant="subtitle1"
          component="h3"
          title={snapshot.title}
          sx={{ ...oneLine, fontWeight: 500 }}
        >
          {snapshot.title}
        </Typography>
        <Box sx={{ flexShrink: 0 }}>
          <SnapshotStatusChip status={status} />
        </Box>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={oneLine}>
        {meta}
      </Typography>
    </CardContent>
  );

  return (
    <Card variant="outlined" data-testid="snapshot-card">
      {publishAllowed ? (
        <CardActionArea
          onClick={() => onOpen(snapshot)}
          aria-label={t('snapshotTab.openDetails', { title: snapshot.title })}
        >
          {summary}
        </CardActionArea>
      ) : (
        summary
      )}
      <CardActions sx={{ justifyContent: 'flex-end', pt: 0, flexWrap: 'wrap' }}>
        {publishAllowed && status !== 'takenDown' && (
          <>
            <Button
              size="small"
              startIcon={<ContentCopyIcon />}
              onClick={() => onCopyLink(snapshot)}
            >
              {t('snapshotTab.copyLink')}
            </Button>
            {!phone && (
              <Button
                size="small"
                startIcon={<OpenInNewIcon />}
                href={snapshotUrl(snapshot.hash)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('snapshotTab.open')}
              </Button>
            )}
          </>
        )}
        <IconButton
          size="small"
          aria-label={t('snapshotTab.moreActions', { title: snapshot.title })}
          aria-controls={menuAnchor ? menuId : undefined}
          aria-haspopup="true"
          aria-expanded={menuAnchor ? 'true' : undefined}
          onClick={(e) => setMenuAnchor(e.currentTarget)}
        >
          <MoreHorizIcon />
        </IconButton>
        <Menu
          id={menuId}
          anchorEl={menuAnchor}
          open={!!menuAnchor}
          onClose={() => setMenuAnchor(null)}
        >
          {publishAllowed && phone && status !== 'takenDown' && (
            <MenuItem
              component="a"
              href={snapshotUrl(snapshot.hash)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuAnchor(null)}
            >
              <ListItemIcon>
                <OpenInNewIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('snapshotTab.open')}</ListItemText>
            </MenuItem>
          )}
          {publishAllowed && status !== 'takenDown' && (
            <MenuItem onClick={closeThen(() => onOpen(snapshot, 'embed'))}>
              <ListItemIcon>
                <CodeIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('snapshotTab.embedCode')}</ListItemText>
            </MenuItem>
          )}
          {publishAllowed && (
            <MenuItem onClick={closeThen(() => onRename(snapshot))}>
              <ListItemIcon>
                <EditIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('snapshotTab.rename')}</ListItemText>
            </MenuItem>
          )}
          <MenuItem onClick={closeThen(() => onDelete(snapshot))}>
            <ListItemIcon>
              <DeleteIcon fontSize="small" color="error" />
            </ListItemIcon>
            <ListItemText>{t('snapshotTab.delete')}</ListItemText>
          </MenuItem>
        </Menu>
      </CardActions>
    </Card>
  );
};
