import { FormEvent, useState } from 'react';
import {
  Alert,
  Button,
  Chip,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  isAssistantEnabled,
  type ProviderKeys,
  removeProviderKey,
  saveProviderKey,
} from '../assistant/api.ts';
import { toastError } from '../../utils/toastError.tsx';
import { SettingsCard } from './SettingsCard.tsx';
import { PROVIDER_KEYS_QUERY, useProviderKeys } from './useProviderKeys.ts';

const ProviderKeyCard = ({
  provider,
  allowed,
}: {
  provider: ProviderKeys['providers'][number];
  allowed: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [value, setValue] = useState('');
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: PROVIDER_KEYS_QUERY });
  const save = useMutation({
    mutationFn: () => saveProviderKey(provider.id, value.trim()),
    onSuccess: () => {
      setValue('');
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => removeProviderKey(provider.id),
    onSuccess: refresh,
    onError: (error) =>
      toastError(t, { what: t('userSettings.removeKeyFailed'), error }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim()) save.mutate();
  };

  return (
    <SettingsCard title={provider.label}>
      {provider.key ? (
        <Stack
          direction="row"
          spacing={2}
          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Chip
            size="small"
            color={allowed ? 'success' : 'default'}
            label={t(
              allowed ? 'userSettings.keyInUse' : 'userSettings.keyNotUsed',
            )}
          />
          <Typography variant="body2">
            {t('userSettings.keySaved', {
              last4: provider.key.last4,
              date: new Date(provider.key.updatedAt).toLocaleDateString(
                i18n.language,
              ),
            })}
          </Typography>
          <Button
            size="small"
            color="error"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
            aria-label={t('userSettings.removeKeyOf', {
              provider: provider.label,
            })}
          >
            {t('userSettings.removeKey')}
          </Button>
        </Stack>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t('userSettings.noKey')}
        </Typography>
      )}
      {allowed && (
        <Stack
          component="form"
          direction="row"
          spacing={2}
          onSubmit={submit}
          sx={{ alignItems: 'flex-start' }}
        >
          <TextField
            size="small"
            fullWidth
            type="password"
            autoComplete="off"
            label={t(
              provider.key
                ? 'userSettings.replaceKeyOf'
                : 'userSettings.apiKeyOf',
              { provider: provider.label },
            )}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              save.reset();
            }}
            error={save.isError}
            helperText={
              save.isError
                ? save.error.message
                : t('userSettings.keyChecked', { provider: provider.label })
            }
          />
          <Button
            type="submit"
            variant="contained"
            disabled={!value.trim() || save.isPending}
          >
            {t('userSettings.saveKey')}
          </Button>
        </Stack>
      )}
    </SettingsCard>
  );
};

/** The user's own API keys for the assistant (Pro and Max plans). */
export const AiProvidersSection = () => {
  const { t } = useTranslation();
  const { data: keys, error, isLoading } = useProviderKeys();

  if (isLoading) return <Skeleton width="60%" />;
  if (error) {
    return <Alert severity="error">{t('userSettings.listKeysFailed')}</Alert>;
  }
  if (!isAssistantEnabled() || !keys?.enabled) {
    return <Alert severity="info">{t('userSettings.keysUnavailable')}</Alert>;
  }
  return (
    <Stack spacing={3} sx={{ maxWidth: 640 }}>
      <Typography variant="body2">
        {t('userSettings.aiProvidersDescription')}
      </Typography>
      {!keys.allowed && (
        <Alert severity="info">{t('userSettings.keysNeedPlan')}</Alert>
      )}
      {keys.providers.map((provider) => (
        <ProviderKeyCard
          key={provider.id}
          provider={provider}
          allowed={keys.allowed}
        />
      ))}
    </Stack>
  );
};
