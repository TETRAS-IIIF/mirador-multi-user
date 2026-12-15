import { Box, Tab, Tabs } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { getAllUsers } from '../api/getAllUsers.ts';
import { User } from '../../auth/types/types.ts';
import { AdminSettingsTab, AdminSystemTab } from './AdminSettings.tsx';
import { AdminUsersTab } from './AdminUsersTab.tsx';
import { isAssistantEnabled } from '../../assistant/api.ts';
import { AssistantUsageDashboard } from '../../assistant/components/AssistantUsageDashboard.tsx';
import {
  ADMIN_TABS,
  AdminTab,
  adminPath,
  currentAppRoute,
} from '../../../routes/appPaths.ts';

const DEFAULT_TAB: AdminTab = 'users';

/**
 * The admin page, one tab per section. The tab is in the URL
 * (`/app/admin/:tab`), so it can be bookmarked and Back returns to it.
 */
export const AdminPanel = () => {
  const [users, setUsers] = useState<User[]>([]);
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const fetchUsers = useCallback(async () => {
    setUsers(await getAllUsers());
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // The usage tab only shows the assistant's usage for now.
  const tabs = ADMIN_TABS.filter(
    (tab) => tab !== 'usage' || isAssistantEnabled(),
  );
  const requested = currentAppRoute(location.pathname).adminTab;
  const tab = requested && tabs.includes(requested) ? requested : DEFAULT_TAB;

  return (
    <Box sx={{ margin: 1 }}>
      <Tabs
        value={tab}
        onChange={(_event, next: AdminTab) => navigate(adminPath(next))}
        variant="scrollable"
        allowScrollButtonsMobile
        aria-label={t('admin_tabs')}
        sx={{ borderBottom: 1, borderColor: 'divider' }}
      >
        {tabs.map((id) => (
          <Tab
            key={id}
            value={id}
            label={t(`admin_tab_${id}`)}
            id={`admin-tab-${id}`}
            aria-controls={`admin-tabpanel-${id}`}
          />
        ))}
      </Tabs>
      <Box
        role="tabpanel"
        id={`admin-tabpanel-${tab}`}
        aria-labelledby={`admin-tab-${tab}`}
        sx={{ paddingTop: 2 }}
      >
        {tab === 'users' && (
          <AdminUsersTab users={users} fetchUsers={fetchUsers} />
        )}
        {tab === 'usage' && <AssistantUsageDashboard users={users} />}
        {tab === 'settings' && <AdminSettingsTab />}
        {tab === 'system' && <AdminSystemTab />}
      </Box>
    </Box>
  );
};
