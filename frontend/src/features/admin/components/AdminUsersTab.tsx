import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { Dispatch, SetStateAction, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { MMUModal } from '../../../components/elements/modal.tsx';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import { CreateUserForm } from './CreateUserForm.tsx';
import { AdminCollapsibleTable, Column } from './adminCollapsibleTable.tsx';
import {
  ADMIN_USER_FILTERS,
  ADMIN_USERS_QUERY_KEY,
  AdminUserFilter,
  AdminUserSort,
  downloadAdminUsersCsv,
  useAdminUsersPage,
} from '../api/adminUsers.ts';

export const ADMIN_USERS_PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

/** "Users" tab of the admin page: search, filter, sort, export, manage. */
export const AdminUsersTab = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [openAddUserModal, setOpenAddUserModal] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AdminUserFilter>('all');
  const [sort, setSort] = useState<AdminUserSort>('id');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  // The server is asked once typing pauses, from the first page.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const params = { search, filter, sort, order };
  const { data, isFetching, isError } = useAdminUsersPage({
    ...params,
    page,
    pageSize: ADMIN_USERS_PAGE_SIZE,
  });
  const totalPages = data ? Math.ceil(data.total / data.pageSize) : 0;

  const reload = () =>
    queryClient.invalidateQueries({ queryKey: [ADMIN_USERS_QUERY_KEY] });

  // Closing the "create user" dialog reloads the list: a user may be new.
  const setAddUserOpen: Dispatch<SetStateAction<boolean>> = (value) => {
    const open = typeof value === 'function' ? value(openAddUserModal) : value;
    setOpenAddUserModal(open);
    if (!open) reload();
  };

  const handleSort = (key: AdminUserSort) => {
    if (key === sort) {
      setOrder((previous) => (previous === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(key);
      setOrder('asc');
    }
    setPage(1);
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminUsersCsv(params);
    } catch (error) {
      console.error('Users export failed', error);
      toast.error(t('admin_users_export_failed'));
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<AdminUserSort>[] = [
    { label: 'ID', sortKey: 'id' },
    { label: t('mail'), sortKey: 'mail' },
    { label: t('name'), sortKey: 'name' },
    { label: t('admin'), sortKey: 'isAdmin' },
    { label: t('admin_col_mail_confirmed'), sortKey: 'isEmailConfirmed' },
    { label: t('admin_col_terms_accepted'), sortKey: 'termsValidatedAt' },
    { label: t('createdAt'), sortKey: 'createdAt' },
    { label: t('last_connected_at'), sortKey: 'lastConnectedAt' },
    { label: t('admin_col_logins'), sortKey: 'loginCounter' },
    {
      label: t('admin_project_count'),
      align: 'right',
      sortKey: 'projectCount',
    },
    {
      label: t('admin_manifest_count'),
      align: 'right',
      sortKey: 'manifestCount',
    },
    { label: t('admin_media_count'), align: 'right', sortKey: 'mediaCount' },
  ];

  const rows = useMemo(() => {
    const yesNo = (value: boolean) => (value ? t('yes') : t('no'));
    /** A date in the reader's language; '-' when unset. */
    const date = (value: Date | string | null | undefined, withTime = true) => {
      if (!value) return { value: '-' };
      const parsed = new Date(value);
      return {
        value: withTime
          ? parsed.toLocaleString(i18n.language)
          : parsed.toLocaleDateString(i18n.language),
      };
    };
    return (data?.items ?? []).map((user) => ({
      id: user.id,
      canValidate: !user.isEmailConfirmed || !user.termsValidatedAt,
      data: [
        { value: String(user.id) },
        { value: user.mail },
        { value: user.name },
        { value: yesNo(user._isAdmin) },
        { value: yesNo(user.isEmailConfirmed) },
        date(user.termsValidatedAt, false),
        date(user.createdAt),
        date(user.lastConnectedAt),
        { value: user.loginCounter ?? 0 },
        { value: user.projectCount ?? 0, align: 'right' as const },
        { value: user.manifestCount ?? 0, align: 'right' as const },
        { value: user.mediaCount ?? 0, align: 'right' as const },
      ],
    }));
  }, [data, t, i18n.language]);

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
          label={t('admin_users_search')}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 255 } }}
          sx={{ minWidth: 260 }}
        />
        <ToggleButtonGroup
          size="small"
          exclusive
          value={filter}
          onChange={(_event, next: AdminUserFilter | null) => {
            if (next) {
              setFilter(next);
              setPage(1);
            }
          }}
          aria-label={t('admin_users_filter')}
        >
          {ADMIN_USER_FILTERS.map((id) => (
            <ToggleButton key={id} value={id}>
              {t(`admin_users_filter_${id}`)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Box sx={{ flexGrow: 1 }} />
        <Button variant="outlined" onClick={handleExport} loading={exporting}>
          {t('admin_users_export')}
        </Button>
        <Button variant="contained" onClick={() => setOpenAddUserModal(true)}>
          {t('admin_create_user')}
        </Button>
      </Stack>
      {data && (
        <Typography variant="body2" color="text.secondary">
          {t('admin_users_total', { count: data.total })}
        </Typography>
      )}
      {isError && (
        <Alert severity="error">{t('admin_users_load_failed')}</Alert>
      )}
      <Box>
        <LinearProgress
          sx={{ visibility: isFetching ? 'visible' : 'hidden' }}
        />
        <AdminCollapsibleTable
          columns={columns}
          rows={rows}
          sortKey={sort}
          sortDirection={order}
          onSort={handleSort}
          onUserChanged={reload}
        />
      </Box>
      {totalPages > 1 && (
        <PaginationControls
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      )}
      <MMUModal
        openModal={openAddUserModal}
        setOpenModal={setAddUserOpen}
        width={500}
      >
        <CreateUserForm setopenAddUserModal={setAddUserOpen} />
      </MMUModal>
    </Stack>
  );
};
