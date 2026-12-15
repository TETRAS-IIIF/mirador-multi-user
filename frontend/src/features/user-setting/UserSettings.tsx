import { Box, Tab, Tabs, Typography } from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { User } from '../auth/types/types.ts';
import {
  currentAppRoute,
  SETTINGS_TABS,
  SettingsTab,
  settingsTabPath,
} from '../../routes/appPaths.ts';
import { ProfileSection } from './ProfileSection.tsx';
import { SecuritySection } from './SecuritySection.tsx';
import { ApiTokenSection } from './ApiTokenSection.tsx';
import { PlanSection } from './PlanSection.tsx';
import { AccountSection } from './AccountSection.tsx';
import { NotificationsSection } from '../link-check/components/NotificationsSection.tsx';

const TAB_LABEL: Record<SettingsTab, string> = {
  profile: 'userSettings.tabProfile',
  security: 'userSettings.tabSecurity',
  notifications: 'userSettings.tabNotifications',
  plan: 'userSettings.tabPlan',
  api: 'userSettings.tabApi',
  account: 'userSettings.tabAccount',
};

interface IUserSettingsProps {
  user: User;
}

/** The settings page: one tab per topic, each at its own URL. */
export const UserSettings = ({ user }: IUserSettingsProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const tab: SettingsTab =
    currentAppRoute(location.pathname).settingsTab ?? SETTINGS_TABS[0];

  return (
    <Box sx={{ p: 2 }}>
      <Typography variant="h5" component="h1" sx={{ mb: 1 }}>
        {t('userSettings.title')}
      </Typography>
      <Tabs
        value={tab}
        onChange={(_, value: SettingsTab) => navigate(settingsTabPath(value))}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}
      >
        {SETTINGS_TABS.map((value) => (
          <Tab
            key={value}
            value={value}
            label={t(TAB_LABEL[value])}
            id={`settings-tab-${value}`}
            aria-controls={`settings-panel-${value}`}
          />
        ))}
      </Tabs>
      <Box
        role="tabpanel"
        id={`settings-panel-${tab}`}
        aria-labelledby={`settings-tab-${tab}`}
      >
        {tab === 'profile' && <ProfileSection user={user} />}
        {tab === 'security' && <SecuritySection user={user} />}
        {tab === 'notifications' && <NotificationsSection />}
        {tab === 'plan' && <PlanSection />}
        {tab === 'api' && <ApiTokenSection />}
        {tab === 'account' && <AccountSection user={user} />}
      </Box>
    </Box>
  );
};
