import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  LinearProgress,
  Link,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import {
  ModerationReportsParams,
  ModerationSnapshotsParams,
  SNAPSHOT_MODERATIONS,
  SnapshotModeration,
  useModerationReports,
  useModerationSnapshots,
  useResolveReport,
  useSetSnapshotModeration,
} from '../api/moderation.ts';

export const MODERATION_PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

type View = 'reports' | 'snapshots';

/** The public page of a snapshot, opened in a new tab. */
const publicLink = (hash: string) => `/mirador/${hash}/workspace.json`;

const ModerationChip = ({ value }: { value: SnapshotModeration }) => {
  const { t } = useTranslation();
  const color =
    value === 'taken_down'
      ? 'error'
      : value === 'unlisted'
        ? 'warning'
        : 'default';
  return (
    <Chip size="small" color={color} label={t(`moderation_state_${value}`)} />
  );
};

const SnapshotLink = ({ hash, title }: { hash: string; title: string }) => (
  <Link href={publicLink(hash)} target="_blank" rel="noopener noreferrer">
    {title || hash}
  </Link>
);

const useDate = () => {
  const { i18n } = useTranslation();
  return (value: string | null) =>
    value ? new Date(value).toLocaleString(i18n.language) : '-';
};

/** Error toast for a failed admin action. */
const useActionFailed = () => {
  const { t } = useTranslation();
  return (error: unknown) => {
    console.error('Moderation action failed', error);
    toast.error(t('moderation_action_failed'));
  };
};

const ReportsView = () => {
  const { t } = useTranslation();
  const date = useDate();
  const onError = useActionFailed();
  const [status, setStatus] =
    useState<ModerationReportsParams['status']>('open');
  const [page, setPage] = useState(1);
  const { data, isFetching, isError } = useModerationReports({
    status,
    page,
    pageSize: MODERATION_PAGE_SIZE,
  });
  const resolve = useResolveReport();
  const setModeration = useSetSnapshotModeration();
  const totalPages = data ? Math.ceil(data.total / data.pageSize) : 0;

  const decide = (snapshotId: number, moderation: SnapshotModeration) =>
    setModeration.mutate(
      { snapshotId, moderation, resolveReports: true },
      {
        onSuccess: () => toast.success(t('moderation_saved')),
        onError,
      },
    );

  return (
    <Stack spacing={2}>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={status}
        onChange={(_event, next: typeof status | null) => {
          if (next) {
            setStatus(next);
            setPage(1);
          }
        }}
        aria-label={t('moderation_report_status')}
      >
        {(['open', 'resolved', 'all'] as const).map((id) => (
          <ToggleButton key={id} value={id}>
            {t(`moderation_reports_${id}`)}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      {isError && <Alert severity="error">{t('moderation_load_failed')}</Alert>}
      <Box>
        <LinearProgress
          sx={{ visibility: isFetching ? 'visible' : 'hidden' }}
        />
        <TableContainer>
          <Table size="small" aria-label={t('moderation_reports')}>
            <TableHead>
              <TableRow>
                <TableCell>{t('moderation_col_date')}</TableCell>
                <TableCell>{t('moderation_col_snapshot')}</TableCell>
                <TableCell>{t('moderation_col_reason')}</TableCell>
                <TableCell>{t('moderation_col_message')}</TableCell>
                <TableCell>{t('moderation_col_network')}</TableCell>
                <TableCell>{t('moderation_col_state')}</TableCell>
                <TableCell>{t('moderation_col_actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data?.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography variant="body2" color="text.secondary">
                      {t('moderation_no_reports')}
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {data?.items.map((report) => (
                <TableRow key={report.id}>
                  <TableCell>{date(report.createdAt)}</TableCell>
                  <TableCell>
                    <SnapshotLink
                      hash={report.snapshot.hash}
                      title={report.snapshot.title}
                    />
                  </TableCell>
                  <TableCell>
                    {t(`moderation_reason_${report.reason}`)}
                  </TableCell>
                  <TableCell
                    sx={{
                      maxWidth: 320,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {report.message ?? '-'}
                  </TableCell>
                  <TableCell>{report.network ?? '-'}</TableCell>
                  <TableCell>
                    <ModerationChip value={report.snapshot.moderation} />
                  </TableCell>
                  <TableCell>
                    {report.resolvedAt ? (
                      <Typography variant="body2" color="text.secondary">
                        {t('moderation_resolved_on', {
                          date: date(report.resolvedAt),
                        })}
                      </Typography>
                    ) : (
                      <Stack direction="row" spacing={1}>
                        <Button
                          size="small"
                          onClick={() => resolve.mutate(report.id, { onError })}
                        >
                          {t('moderation_resolve')}
                        </Button>
                        {report.snapshot.moderation === 'ok' && (
                          <Button
                            size="small"
                            color="warning"
                            onClick={() =>
                              decide(report.snapshot.id, 'unlisted')
                            }
                          >
                            {t('moderation_unlist')}
                          </Button>
                        )}
                        {report.snapshot.moderation !== 'taken_down' && (
                          <Button
                            size="small"
                            color="error"
                            onClick={() =>
                              decide(report.snapshot.id, 'taken_down')
                            }
                          >
                            {t('moderation_take_down')}
                          </Button>
                        )}
                      </Stack>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>
      {totalPages > 1 && (
        <PaginationControls
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      )}
    </Stack>
  );
};

const SnapshotsView = () => {
  const { t } = useTranslation();
  const date = useDate();
  const onError = useActionFailed();
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState<
    Omit<ModerationSnapshotsParams, 'page' | 'pageSize'>
  >({ search: '', moderation: 'all', listed: 'all', reported: false });
  const [page, setPage] = useState(1);

  // The server is asked once typing pauses, from the first page.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((previous) => ({ ...previous, search: searchInput.trim() }));
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const update = (change: Partial<typeof filters>) => {
    setFilters((previous) => ({ ...previous, ...change }));
    setPage(1);
  };

  const { data, isFetching, isError } = useModerationSnapshots({
    ...filters,
    page,
    pageSize: MODERATION_PAGE_SIZE,
  });
  const setModeration = useSetSnapshotModeration();
  const totalPages = data ? Math.ceil(data.total / data.pageSize) : 0;

  return (
    <Stack spacing={2}>
      <Stack
        direction="row"
        spacing={2}
        useFlexGap
        sx={{ flexWrap: 'wrap', alignItems: 'center' }}
      >
        <TextField
          size="small"
          label={t('moderation_search')}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 255 } }}
          sx={{ minWidth: 240 }}
        />
        <Select
          size="small"
          value={filters.moderation}
          onChange={(event) =>
            update({
              moderation: event.target.value as typeof filters.moderation,
            })
          }
          inputProps={{ 'aria-label': t('moderation_filter_state') }}
        >
          <MenuItem value="all">{t('moderation_all_states')}</MenuItem>
          {SNAPSHOT_MODERATIONS.map((id) => (
            <MenuItem key={id} value={id}>
              {t(`moderation_state_${id}`)}
            </MenuItem>
          ))}
        </Select>
        <Select
          size="small"
          value={filters.listed}
          onChange={(event) =>
            update({ listed: event.target.value as typeof filters.listed })
          }
          inputProps={{ 'aria-label': t('moderation_filter_listed') }}
        >
          <MenuItem value="all">{t('moderation_listed_all')}</MenuItem>
          <MenuItem value="yes">{t('moderation_listed_yes')}</MenuItem>
          <MenuItem value="no">{t('moderation_listed_no')}</MenuItem>
        </Select>
        <FormControlLabel
          control={
            <Checkbox
              checked={filters.reported}
              onChange={(event) => update({ reported: event.target.checked })}
            />
          }
          label={t('moderation_filter_reported')}
        />
      </Stack>
      {data && (
        <Typography variant="body2" color="text.secondary">
          {t('moderation_total', { count: data.total })}
        </Typography>
      )}
      {isError && <Alert severity="error">{t('moderation_load_failed')}</Alert>}
      <Box>
        <LinearProgress
          sx={{ visibility: isFetching ? 'visible' : 'hidden' }}
        />
        <TableContainer>
          <Table size="small" aria-label={t('moderation_snapshots')}>
            <TableHead>
              <TableRow>
                <TableCell>{t('moderation_col_snapshot')}</TableCell>
                <TableCell>{t('moderation_col_author')}</TableCell>
                <TableCell>{t('moderation_col_project')}</TableCell>
                <TableCell>{t('moderation_col_listed')}</TableCell>
                <TableCell align="right">
                  {t('moderation_col_reports')}
                </TableCell>
                <TableCell>{t('moderation_col_updated')}</TableCell>
                <TableCell>{t('moderation_col_state')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data?.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Typography variant="body2" color="text.secondary">
                      {t('moderation_no_snapshots')}
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {data?.items.map((snapshot) => (
                <TableRow key={snapshot.id}>
                  <TableCell>
                    <SnapshotLink hash={snapshot.hash} title={snapshot.title} />
                  </TableCell>
                  <TableCell>
                    {snapshot.authorName || snapshot.creator}
                  </TableCell>
                  <TableCell>{snapshot.projectTitle ?? '-'}</TableCell>
                  <TableCell>{snapshot.listed ? t('yes') : t('no')}</TableCell>
                  <TableCell align="right">{snapshot.openReports}</TableCell>
                  <TableCell>{date(snapshot.updatedAt)}</TableCell>
                  <TableCell>
                    <Select
                      size="small"
                      value={snapshot.moderation}
                      onChange={(event) =>
                        setModeration.mutate(
                          {
                            snapshotId: snapshot.id,
                            moderation: event.target
                              .value as SnapshotModeration,
                          },
                          {
                            onSuccess: () =>
                              toast.success(t('moderation_saved')),
                            onError,
                          },
                        )
                      }
                      inputProps={{
                        'aria-label': t('moderation_state_of', {
                          title: snapshot.title,
                        }),
                      }}
                    >
                      {SNAPSHOT_MODERATIONS.map((id) => (
                        <MenuItem key={id} value={id}>
                          {t(`moderation_state_${id}`)}
                        </MenuItem>
                      ))}
                    </Select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>
      {totalPages > 1 && (
        <PaginationControls
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      )}
    </Stack>
  );
};

/**
 * "Moderation" tab of the admin page: visitors' reports, and every published
 * snapshot with its state (ok, unlisted: out of Explore, taken down: link
 * off too).
 */
export const ModerationTab = () => {
  const { t } = useTranslation();
  const [view, setView] = useState<View>('reports');
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {t('moderation_intro')}
      </Typography>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={view}
        onChange={(_event, next: View | null) => next && setView(next)}
        aria-label={t('moderation_view')}
      >
        <ToggleButton value="reports">{t('moderation_reports')}</ToggleButton>
        <ToggleButton value="snapshots">
          {t('moderation_snapshots')}
        </ToggleButton>
      </ToggleButtonGroup>
      {view === 'reports' ? <ReportsView /> : <SnapshotsView />}
    </Stack>
  );
};
