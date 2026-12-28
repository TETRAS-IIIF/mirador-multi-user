import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useUser } from '../../../utils/auth.tsx';
import { adminPath } from '../../../routes/appPaths.ts';
import {
  ADMIN_USER_QUERY_KEY,
  ADMIN_USERS_QUERY_KEY,
  AdminUserDetailItem,
  useAdminUser,
  useAdminUserPlan,
} from '../api/adminUsers.ts';
import { AdminUserActions } from './AdminUserActions.tsx';
import { AdminUserPlan } from './AdminUserPlan.tsx';

const Section = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <Paper variant="outlined" sx={{ padding: 2 }}>
    <Typography variant="h6" gutterBottom>
      {title}
    </Typography>
    {children}
  </Paper>
);

/** The admin page of one user: account, content, actions. */
export const AdminUserDetail = ({ userId }: { userId: number }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentUser = useUser();
  const { data, isPending, isError } = useAdminUser(userId);
  const { data: plan } = useAdminUserPlan(userId);

  // Back to the list as it was (search, filter, page), when we came from it.
  const listSearch = (useLocation().state as { listSearch?: string } | null)
    ?.listSearch;
  const backToList = () => navigate(`${adminPath('users')}${listSearch ?? ''}`);
  const reload = () => {
    queryClient.invalidateQueries({ queryKey: [ADMIN_USER_QUERY_KEY, userId] });
    queryClient.invalidateQueries({ queryKey: [ADMIN_USERS_QUERY_KEY] });
  };

  const back = (
    <Button startIcon={<ArrowBackIcon />} onClick={backToList}>
      {t('admin_user_back')}
    </Button>
  );
  if (isPending) {
    return (
      <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
        {back}
        <CircularProgress aria-label={t('admin_user_loading')} />
      </Stack>
    );
  }
  if (isError || !data) {
    return (
      <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
        {back}
        <Alert severity="error">{t('admin_user_not_found')}</Alert>
      </Stack>
    );
  }

  const { user } = data;
  const date = (value?: Date | string | null) =>
    value ? new Date(value).toLocaleString(i18n.language) : '-';
  const facts: [string, ReactNode][] = [
    ['ID', user.id],
    [t('createdAt'), date(user.createdAt)],
    [t('last_connected_at'), date(user.lastConnectedAt)],
    [t('admin_col_logins'), user.loginCounter ?? 0],
    [t('admin_col_mail_confirmed'), user.isEmailConfirmed ? t('yes') : t('no')],
    [t('admin_col_terms_accepted'), date(user.termsValidatedAt)],
    [t('admin_user_language'), user.preferredLanguage ?? '-'],
  ];
  const latest = (
    label: string,
    count: number | undefined,
    items: AdminUserDetailItem[],
  ) => (
    <Box sx={{ minWidth: 220, flex: 1 }}>
      <Typography variant="subtitle1">
        {label} ({count ?? 0})
      </Typography>
      {items.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t('admin_user_none')}
        </Typography>
      ) : (
        <List dense disablePadding>
          {items.map((item) => (
            <ListItem key={item.id} disableGutters>
              <ListItemText
                primary={item.title || `#${item.id}`}
                secondary={new Date(item.createdAt).toLocaleDateString(
                  i18n.language,
                )}
              />
            </ListItem>
          ))}
        </List>
      )}
    </Box>
  );

  return (
    <Stack spacing={2}>
      <Box>{back}</Box>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ flexWrap: 'wrap', alignItems: 'center' }}
      >
        <Typography variant="h5" component="h2">
          {user.name}
        </Typography>
        <Typography color="text.secondary">{user.mail}</Typography>
        {user._isAdmin && (
          <Chip size="small" color="primary" label={t('admin')} />
        )}
        {user.suspendedAt && (
          <Chip
            size="small"
            color="warning"
            label={t('admin_user_suspended_since', {
              date: date(user.suspendedAt),
            })}
          />
        )}
        {(!user.isEmailConfirmed || !user.termsValidatedAt) && (
          <Chip size="small" label={t('admin_users_filter_toValidate')} />
        )}
      </Stack>
      <Section title={t('admin_user_account')}>
        <Box
          component="dl"
          sx={{
            display: 'grid',
            gridTemplateColumns: 'max-content 1fr',
            columnGap: 3,
            rowGap: 1,
            margin: 0,
          }}
        >
          {facts.map(([label, value]) => (
            <Box key={label} sx={{ display: 'contents' }}>
              <Typography component="dt" color="text.secondary">
                {label}
              </Typography>
              <Typography component="dd" sx={{ margin: 0 }}>
                {value}
              </Typography>
            </Box>
          ))}
        </Box>
      </Section>
      {plan?.plan && (
        <Section title={t('admin_user_plan')}>
          <AdminUserPlan user={user} status={plan} />
        </Section>
      )}
      <Section title={t('admin_user_content')}>
        <Stack direction="row" spacing={3} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {latest(
            t('admin_project_count'),
            user.projectCount,
            data.latestProjects,
          )}
          {latest(
            t('admin_manifest_count'),
            user.manifestCount,
            data.latestManifests,
          )}
          {latest(t('admin_media_count'), user.mediaCount, data.latestMedia)}
        </Stack>
      </Section>
      <Section title={t('admin_user_actions')}>
        <AdminUserActions
          user={user}
          isSelf={currentUser.data?.id === user.id}
          onChanged={reload}
          onDeleted={() => {
            queryClient.invalidateQueries({
              queryKey: [ADMIN_USERS_QUERY_KEY],
            });
            backToList();
          }}
        />
      </Section>
    </Stack>
  );
};
