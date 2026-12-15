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
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MMUModal } from '../../../components/elements/modal.tsx';
import { PaginationControls } from '../../../components/elements/Pagination.tsx';
import { CreateUserForm } from './CreateUserForm.tsx';
import { AdminUsersTable, Column } from './AdminUsersTable.tsx';
import {
  ADMIN_USER_FILTERS,
  ADMIN_USER_SORTS,
  ADMIN_USERS_QUERY_KEY,
  AdminUserFilter,
  AdminUserSort,
  downloadAdminUsersCsv,
  useAdminUsersPage,
} from '../api/adminUsers.ts';

export const ADMIN_USERS_PAGE_SIZE = 25;

const DEFAULTS: Record<string, string | number> = {
  search: '',
  filter: 'all',
  sort: 'id',
  order: 'asc',
  page: 1,
};

/** The list's view from the URL query; anything unknown falls back. */
const readListQuery = (query: URLSearchParams) => {
  const filter = query.get('filter') ?? '';
  const sort = query.get('sort') ?? '';
  const page = Number(query.get('page'));
  return {
    search: (query.get('search') ?? '').trim(),
    filter: (ADMIN_USER_FILTERS as readonly string[]).includes(filter)
      ? (filter as AdminUserFilter)
      : 'all',
    sort: (ADMIN_USER_SORTS as readonly string[]).includes(sort)
      ? (sort as AdminUserSort)
      : 'id',
    order: query.get('order') === 'desc' ? ('desc' as const) : ('asc' as const),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
};
const SEARCH_DELAY_MS = 300;

/** "Users" tab of the admin page: search, filter, sort, export, manage. */
export const AdminUsersTab = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [openAddUserModal, setOpenAddUserModal] = useState(false);
  const [searchInput, setSearchInput] = useState(
    () => readListQuery(new URLSearchParams(window.location.search)).search,
  );
  const [exporting, setExporting] = useState(false);

  // Search, filter, sort and page live in the URL query: a view can be
  // bookmarked, and coming back from a user's page restores it.
  const [searchParams, setSearchParams] = useSearchParams();
  const { search, filter, sort, order, page } = readListQuery(searchParams);
  const updateQuery = (changes: Record<string, string | number | null>) =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '' || value === DEFAULTS[key]) {
            next.delete(key);
          } else {
            next.set(key, String(value));
          }
        }
        return next;
      },
      { replace: true },
    );
  const setPage = (next: number) => updateQuery({ page: next });

  // The server is asked once typing pauses, from the first page.
  useEffect(() => {
    const typed = searchInput.trim();
    if (typed === search) return;
    const timer = setTimeout(
      () => updateQuery({ search: typed, page: null }),
      SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- updateQuery is recreated every render
  }, [searchInput, search]);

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

  const handleSort = (key: AdminUserSort) =>
    updateQuery({
      sort: key,
      order: key === sort && order === 'asc' ? 'desc' : 'asc',
      page: null,
    });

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
    { label: t('mail'), sortKey: 'mail' },
    { label: 'ID', sortKey: 'id' },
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
      mail: user.mail,
      suspended: Boolean(user.suspendedAt),
      cells: [
        { value: String(user.id) },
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
            if (next) updateQuery({ filter: next, page: null });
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
        <AdminUsersTable
          columns={columns}
          rows={rows}
          sortKey={sort}
          sortDirection={order}
          onSort={handleSort}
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
