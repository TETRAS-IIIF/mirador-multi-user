import { useState } from 'react';
import {
  Alert,
  Button,
  Chip,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  AdminLinkCheck,
  runAdminLinkCheck,
  useAdminLinkChecks,
} from '../api.ts';
import { linkProblemText } from '../linkProblemText.ts';

/** Admin page, Links tab: every suspect or broken link, with details. */
export const LinkCheckAdminTab = () => {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(50);
  const { data, error, isLoading } = useAdminLinkChecks({
    status: status || undefined,
    page: page + 1,
    size,
  });
  const run = useMutation({
    mutationFn: runAdminLinkCheck,
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ['admin-link-checks'] }),
  });

  const when = (date: string | null) =>
    date
      ? new Date(date).toLocaleString(i18n.language, {
          dateStyle: 'short',
          timeStyle: 'short',
        })
      : '—';
  const item = (row: AdminLinkCheck) =>
    `${t(row.resourceType === 'manifest' ? 'linkCheck.admin.manifest' : 'linkCheck.admin.media')} #${row.resourceId}${row.title ? ` · ${row.title}` : ''}`;

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {t('linkCheck.admin.description')}
      </Typography>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <FormControl size="small" sx={{ minWidth: 180 }}>
          <InputLabel id="link-check-status">
            {t('linkCheck.admin.status')}
          </InputLabel>
          <Select
            labelId="link-check-status"
            label={t('linkCheck.admin.status')}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(0);
            }}
          >
            <MenuItem value="">{t('linkCheck.admin.notOk')}</MenuItem>
            <MenuItem value="broken">{t('linkCheck.status.broken')}</MenuItem>
            <MenuItem value="suspect">{t('linkCheck.status.suspect')}</MenuItem>
          </Select>
        </FormControl>
        <Button
          variant="outlined"
          disabled={run.isPending || data?.running}
          onClick={() => run.mutate()}
        >
          {data?.running || run.data?.running
            ? t('linkCheck.admin.running')
            : t('linkCheck.admin.runNow')}
        </Button>
      </Stack>
      {run.isError && (
        <Alert severity="error">{t('linkCheck.admin.runFailed')}</Alert>
      )}
      {error ? (
        <Alert severity="error">{t('linkCheck.admin.loadFailed')}</Alert>
      ) : isLoading ? null : !data?.items.length ? (
        <Typography>{t('linkCheck.admin.empty')}</Typography>
      ) : (
        <>
          <TableContainer>
            <Table size="small" aria-label={t('admin_tab_links')}>
              <TableHead>
                <TableRow>
                  <TableCell>{t('linkCheck.admin.status')}</TableCell>
                  <TableCell>{t('linkCheck.admin.item')}</TableCell>
                  <TableCell>{t('linkCheck.admin.reason')}</TableCell>
                  <TableCell>{t('linkCheck.admin.since')}</TableCell>
                  <TableCell>{t('linkCheck.admin.lastChecked')}</TableCell>
                  <TableCell>{t('linkCheck.admin.owner')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.items.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Chip
                        size="small"
                        color={row.status === 'broken' ? 'warning' : 'default'}
                        label={t(`linkCheck.status.${row.status}`)}
                      />
                    </TableCell>
                    <TableCell sx={{ maxWidth: 320 }}>
                      <Typography variant="body2" noWrap title={item(row)}>
                        {item(row)}
                      </Typography>
                      {row.url && (
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ wordBreak: 'break-all' }}
                        >
                          {row.url}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      <Tooltip title={row.detail ?? ''}>
                        <span>{linkProblemText(t, row)}</span>
                      </Tooltip>
                    </TableCell>
                    <TableCell>{when(row.brokenSince)}</TableCell>
                    <TableCell>{when(row.lastCheckedAt)}</TableCell>
                    <TableCell>{row.idCreator ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={data.total}
            page={page}
            onPageChange={(_, next) => setPage(next)}
            rowsPerPage={size}
            onRowsPerPageChange={(event) => {
              setSize(Number(event.target.value));
              setPage(0);
            }}
            rowsPerPageOptions={[25, 50, 100]}
          />
        </>
      )}
    </Stack>
  );
};
