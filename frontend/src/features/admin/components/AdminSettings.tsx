import { Stack } from '@mui/material';
import { useEffect, useState } from 'react';
import { Settings } from '../types/type.ts';
import { fetchBackendAPIConnected } from '../../../utils/fetchBackendAPI.ts';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { UnMutableSettingsViewer } from './UnMutableSettingsViewer.tsx';
import { MutableSettingsEditor } from './MutableSettingsEditor.tsx';
import dayjs from 'dayjs';
import { AdminActions } from './AdminActions.tsx';

/** Every setting and the instance information (admin only), once loaded. */
const useInstanceSettings = () => {
  const [settings, setSettings] = useState<Settings>();
  const { t, i18n } = useTranslation();

  const fetchSettings = async () => {
    // Every setting and instance information: admin only.
    const responseSettings: Settings = await fetchBackendAPIConnected(
      'settings/admin',
      {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      },
      undefined,
      () => {
        toast.error(t('error_fetch_settings'));
      },
    );
    const formattedUnMutableSettings = responseSettings.unMutableSettings.map(
      ([key, value]) => {
        if (['LAST_STARTING_TIME', 'LAST_MIGRATION'].includes(key)) {
          return [
            key,
            dayjs(value).locale(i18n.language).format('LLLL').toString(),
          ] as [string, string];
        }

        return [key, value] as [string, string];
      },
    );
    setSettings({
      ...responseSettings,
      unMutableSettings: formattedUnMutableSettings,
    });
  };

  useEffect(() => {
    fetchSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on mount only; the functions it calls are recreated on every render
  }, []);

  return settings;
};

/** "Settings" tab: the settings an admin can change. */
export const AdminSettingsTab = () => {
  const settings = useInstanceSettings();
  return settings ? (
    <MutableSettingsEditor settings={settings.mutableSettings} />
  ) : null;
};

/** "System" tab: admin actions and read-only instance information. */
export const AdminSystemTab = () => {
  const settings = useInstanceSettings();
  return (
    <Stack spacing={3}>
      <AdminActions />
      {settings && (
        <UnMutableSettingsViewer settings={settings.unMutableSettings} />
      )}
    </Stack>
  );
};
