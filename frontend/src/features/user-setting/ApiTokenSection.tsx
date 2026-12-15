import { useState } from 'react';
import {
  Alert,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Tooltip,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import storage from '../../utils/storage.ts';
import { SettingsCard } from './SettingsCard.tsx';

/**
 * The token of this browser session, for scripts. Read at each render, so it
 * is the current one after a password or email change.
 */
export const ApiTokenSection = () => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const token: string = storage.getToken() ?? '';

  const copy = async () => {
    await navigator.clipboard.writeText(token);
    toast.success(t('tokenCopiedToast'));
  };

  return (
    <SettingsCard
      title={t('labelApiToken')}
      description={t('userSettings.apiTokenDescription')}
    >
      <Alert severity="warning">{t('userSettings.apiTokenWarning')}</Alert>
      <TextField
        label={t('labelApiToken')}
        value={visible ? token : '•'.repeat(32)}
        fullWidth
        slotProps={{
          htmlInput: { readOnly: true, 'aria-readonly': true },
          input: {
            endAdornment: (
              <InputAdornment position="end">
                <Stack direction="row">
                  <Tooltip
                    title={t(
                      visible
                        ? 'userSettings.hideToken'
                        : 'userSettings.showToken',
                    )}
                  >
                    <IconButton
                      aria-label={t(
                        visible
                          ? 'userSettings.hideToken'
                          : 'userSettings.showToken',
                      )}
                      onClick={() => setVisible((v) => !v)}
                    >
                      {visible ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={t('tooltipButtonToken')}>
                    <IconButton
                      aria-label={t('tooltipButtonToken')}
                      onClick={copy}
                    >
                      <ContentCopyIcon />
                    </IconButton>
                  </Tooltip>
                </Stack>
              </InputAdornment>
            ),
          },
        }}
      />
    </SettingsCard>
  );
};
