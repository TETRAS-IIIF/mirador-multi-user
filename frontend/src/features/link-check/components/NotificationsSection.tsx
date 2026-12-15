import { FormControlLabel, Skeleton, Switch, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SettingsCard } from '../../user-setting/SettingsCard.tsx';
import { getLinkCheckPreferences, setLinkCheckPreferences } from '../api.ts';

const KEY = ['link-check-preferences'];

/** Settings, Notifications tab: the broken link mail. */
export const NotificationsSection = () => {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { data, error } = useQuery({
    queryKey: KEY,
    queryFn: getLinkCheckPreferences,
  });
  const save = useMutation({
    mutationFn: setLinkCheckPreferences,
    onSuccess: (saved) => client.setQueryData(KEY, saved),
  });

  return (
    <SettingsCard
      title={t('linkCheck.settings.title')}
      description={t('linkCheck.settings.description')}
    >
      {error ? (
        <Typography color="error">{t('linkCheck.settings.failed')}</Typography>
      ) : !data ? (
        <Skeleton height={40} />
      ) : (
        <FormControlLabel
          control={
            <Switch
              checked={data.linkCheckMails}
              disabled={save.isPending}
              onChange={(_, checked) => save.mutate(checked)}
            />
          }
          label={t('linkCheck.settings.mails')}
        />
      )}
      {save.isError && (
        <Typography color="error" variant="body2">
          {t('linkCheck.settings.saveFailed')}
        </Typography>
      )}
    </SettingsCard>
  );
};
