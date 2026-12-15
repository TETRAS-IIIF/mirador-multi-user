import { Button, Grid } from '@mui/material';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User } from '../../auth/types/types.ts';
import { MMUModal } from '../../../components/elements/modal.tsx';
import { CreateUserForm } from './CreateUserForm.tsx';
import { AdminCollapsibleTable } from './adminCollapsibleTable.tsx';

interface AdminUsersTabProps {
  users: User[];
  fetchUsers: () => Promise<void>;
}

/** "Users" tab of the admin page: create a user, list and manage them. */
export const AdminUsersTab = ({ users, fetchUsers }: AdminUsersTabProps) => {
  const [openAddUserModal, setOpenAddUserModal] = useState(false);
  const { t, i18n } = useTranslation();

  const columns = [
    { label: 'ID', align: 'left' as const, sortKey: 'id' },
    { label: t('mail'), align: 'left' as const, sortKey: 'mail' },
    { label: t('name'), align: 'left' as const, sortKey: 'name' },
    { label: t('admin'), align: 'left' as const, sortKey: '_isAdmin' },
    {
      label: t('emailConfirmed'),
      align: 'left' as const,
      sortKey: 'isEmailConfirmed',
    },
    {
      label: t('terms_validated_at'),
      align: 'left' as const,
      sortKey: 'terms_validated_at',
    },
    { label: t('createdAt'), align: 'left' as const, sortKey: 'createdAt' },
    {
      label: t('last_connected_at'),
      align: 'left' as const,
      sortKey: 'last_connected_at',
    },
    {
      label: t('login_count'),
      align: 'left' as const,
      sortKey: 'login_count',
    },
    {
      label: t('admin_project_count'),
      align: 'right' as const,
      sortKey: 'projectCount',
    },
    {
      label: t('admin_manifest_count'),
      align: 'right' as const,
      sortKey: 'manifestCount',
    },
    {
      label: t('admin_media_count'),
      align: 'right' as const,
      sortKey: 'mediaCount',
    },
  ];

  const rows = useMemo(() => {
    const yesNo = (value: boolean) => (value ? t('yes') : t('no'));
    /** A date in the reader's language, sorted by time; '-' when unset. */
    const date = (value: Date | string | null | undefined, withTime = true) => {
      if (!value) return { value: '-', sortValue: 0, align: 'left' as const };
      const parsed = new Date(value);
      return {
        value: withTime
          ? parsed.toLocaleString(i18n.language)
          : parsed.toLocaleDateString(i18n.language),
        sortValue: parsed.getTime(),
        align: 'left' as const,
      };
    };
    return users.map((user) => ({
      id: user.id,
      canValidate: !user.isEmailConfirmed || !user.termsValidatedAt,
      data: [
        { value: String(user.id), align: 'left' as const, sortValue: user.id },
        { value: user.mail, align: 'left' as const },
        { value: user.name, align: 'left' as const },
        { value: yesNo(user._isAdmin), align: 'left' as const },
        { value: yesNo(user.isEmailConfirmed), align: 'left' as const },
        date(user.termsValidatedAt, false),
        date(user.createdAt),
        date(user.lastConnectedAt),
        { value: user.loginCounter ?? 0, align: 'left' as const },
        { value: user.projectCount ?? 0, align: 'right' as const },
        { value: user.manifestCount ?? 0, align: 'right' as const },
        { value: user.mediaCount ?? 0, align: 'right' as const },
      ],
    }));
  }, [users, t, i18n.language]);

  return (
    <Grid container spacing={2} sx={{ flexDirection: 'column' }}>
      <Grid>
        <Button
          variant="contained"
          onClick={() => setOpenAddUserModal(!openAddUserModal)}
        >
          {t('admin_create_user')}
        </Button>
      </Grid>
      <Grid>
        <AdminCollapsibleTable
          columns={columns}
          rows={rows}
          fetchUsers={fetchUsers}
        />
      </Grid>
      <MMUModal
        openModal={openAddUserModal}
        setOpenModal={setOpenAddUserModal}
        width={500}
      >
        <CreateUserForm setopenAddUserModal={setOpenAddUserModal} />
      </MMUModal>
    </Grid>
  );
};
