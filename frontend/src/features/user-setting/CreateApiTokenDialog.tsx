import { FormEvent, useState } from 'react';
import {
  Alert,
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { ApiTokenScope, CreateApiTokenRequest } from './api/apiTokens.ts';

/** Days before expiry offered; 0 stands for "never". */
const EXPIRY_CHOICES = [30, 90, 365, 0];

interface CreateApiTokenDialogProps {
  onCreate: (request: CreateApiTokenRequest) => Promise<string>;
  onClose: () => void;
}

/** Asks for a name, a scope and an expiry, then shows the new token once. */
export const CreateApiTokenDialog = ({
  onCreate,
  onClose,
}: CreateApiTokenDialogProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [scope, setScope] = useState<ApiTokenScope>('read');
  const [expiry, setExpiry] = useState(90);
  const [pending, setPending] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setPending(true);
    try {
      setToken(
        await onCreate({
          name: name.trim(),
          scope,
          expiresInDays: expiry || null,
        }),
      );
    } finally {
      setPending(false);
    }
  };

  const copy = async () => {
    if (!token) return;
    await navigator.clipboard.writeText(token);
    toast.success(t('tokenCopiedToast'));
  };

  if (token) {
    return (
      <Stack spacing={2}>
        <Typography variant="h6">
          {t('userSettings.tokenCreatedTitle')}
        </Typography>
        <Alert severity="warning">{t('userSettings.tokenShownOnce')}</Alert>
        <TextField
          label={t('labelApiToken')}
          value={token}
          fullWidth
          slotProps={{
            htmlInput: { readOnly: true, 'data-testid': 'new-api-token' },
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <Tooltip title={t('tooltipButtonToken')}>
                    <IconButton
                      aria-label={t('tooltipButtonToken')}
                      onClick={copy}
                    >
                      <ContentCopyIcon />
                    </IconButton>
                  </Tooltip>
                </InputAdornment>
              ),
            },
          }}
        />
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Button variant="contained" onClick={onClose}>
            {t('userSettings.done')}
          </Button>
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack component="form" spacing={2} onSubmit={handleSubmit}>
      <Typography variant="h6">{t('userSettings.newToken')}</Typography>
      <TextField
        label={t('userSettings.tokenName')}
        helperText={t('userSettings.tokenNameHelp')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        autoFocus
        fullWidth
        slotProps={{ htmlInput: { maxLength: 100 } }}
      />
      <FormControl>
        <FormLabel id="api-token-scope">
          {t('userSettings.tokenScope')}
        </FormLabel>
        <RadioGroup
          aria-labelledby="api-token-scope"
          value={scope}
          onChange={(e) => setScope(e.target.value as ApiTokenScope)}
        >
          <FormControlLabel
            value="read"
            control={<Radio />}
            label={t('userSettings.scopeReadLong')}
          />
          <FormControlLabel
            value="write"
            control={<Radio />}
            label={t('userSettings.scopeWriteLong')}
          />
        </RadioGroup>
      </FormControl>
      <TextField
        select
        label={t('userSettings.tokenExpiry')}
        value={expiry}
        onChange={(e) => setExpiry(Number(e.target.value))}
        fullWidth
      >
        {EXPIRY_CHOICES.map((days) => (
          <MenuItem key={days} value={days}>
            {days
              ? t('userSettings.expiresInDays', { count: days })
              : t('userSettings.neverExpires')}
          </MenuItem>
        ))}
      </TextField>
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'flex-end' }}>
        <Button onClick={onClose}>{t('userSettings.cancel')}</Button>
        <Button
          type="submit"
          variant="contained"
          disabled={!name.trim() || pending}
        >
          {t('userSettings.generateToken')}
        </Button>
      </Stack>
    </Stack>
  );
};
