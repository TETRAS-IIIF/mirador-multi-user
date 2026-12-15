import { useState } from 'react';
import { Grid, Typography } from '@mui/material';
import { Setting, Settings } from '../types/type.ts';
import { RenderInput } from './RenderInput.tsx';
import { fetchBackendAPIConnected } from '../../../utils/fetchBackendAPI.ts';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { SettingKeys } from '../../../utils/utils.ts';

interface IMutableSettingsEditorProps {
  settings: Setting[];
}

export const MutableSettingsEditor = ({
  settings,
}: IMutableSettingsEditorProps) => {
  const [editableSettings, setEditableSettings] = useState<Setting[]>([
    ...settings,
  ]);
  const queryClient = useQueryClient();

  const { t } = useTranslation();

  const handleRefreshSettings = async () => {
    await queryClient.refetchQueries({ queryKey: ['adminSettings'] });
    queryClient.getQueryData<Settings>(['adminSettings']);
  };

  const handleChange = async (id: number, newValue: string) => {
    const settingToUpdate = editableSettings.find((s) => s.id === id);
    if (!settingToUpdate) return;

    await fetchBackendAPIConnected(
      'settings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          key: settingToUpdate.key,
          value: newValue,
        }),
      },
      () => {
        toast.success(t('setting_updated'));
        handleRefreshSettings();
      },
      () => {
        toast.error(t('error_update_settings'));
      },
    );

    setEditableSettings((prev) =>
      prev.map((setting) =>
        setting.id === id ? { ...setting, value: newValue } : setting,
      ),
    );
  };

  // Explore needs publishing: its switch is greyed out while publishing is off.
  const publish = editableSettings.find(
    ({ key }) => key === SettingKeys.ALLOW_PUBLISH,
  )?.value;
  const publishOff = publish !== undefined && publish !== 'true';
  const isDisabled = (setting: Setting) =>
    setting.key === SettingKeys.EXPLORE_ENABLED && publishOff;

  return (
    <Grid container sx={{ flexDirection: 'column', p: 3 }}>
      <Grid>
        <Typography variant="h6" gutterBottom>
          Mutable Settings
        </Typography>
      </Grid>
      <Grid container sx={{ flexDirection: 'column' }} spacing={2}>
        {editableSettings.map((setting) => (
          <Grid key={setting.id}>
            <RenderInput
              setting={setting}
              handleChange={handleChange}
              disabled={isDisabled(setting)}
              disabledReason={t('explore_enabled_needs_publish')}
            />
          </Grid>
        ))}
      </Grid>
    </Grid>
  );
};
