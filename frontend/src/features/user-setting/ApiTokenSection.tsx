import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Link,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { MMUModal } from '../../components/elements/modal.tsx';
import { toastError } from '../../utils/toastError.tsx';
import { useAdminSettings } from '../../utils/customHooks/useAdminSettings.ts';
import { getSettingValue, SettingKeys } from '../../utils/utils.ts';
import { SettingsCard } from './SettingsCard.tsx';
import { CreateApiTokenDialog } from './CreateApiTokenDialog.tsx';
import {
  ApiToken,
  createApiToken,
  CreateApiTokenRequest,
  listApiTokens,
  revokeAllApiTokens,
  revokeApiToken,
} from './api/apiTokens.ts';

const QUERY_KEY = ['api-tokens'];

/** Personal access tokens: for scripts, revocable, limited to content routes. */
export const ApiTokenSection = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: settings } = useAdminSettings();
  const swaggerUrl = getSettingValue(SettingKeys.SWAGGER_URL, settings);
  const [creating, setCreating] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);

  const {
    data: tokens = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: listApiTokens,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const revoke = useMutation({
    mutationFn: revokeApiToken,
    onSuccess: refresh,
    onError: (err) =>
      toastError(t, { what: t('userSettings.revokeFailed'), error: err }),
  });
  const revokeAll = useMutation({
    mutationFn: revokeAllApiTokens,
    onSuccess: () => {
      setConfirmAll(false);
      return refresh();
    },
    onError: (err) =>
      toastError(t, { what: t('userSettings.revokeFailed'), error: err }),
  });

  const create = async (request: CreateApiTokenRequest) => {
    try {
      const { token } = await createApiToken(request);
      await refresh();
      return token;
    } catch (err) {
      toastError(t, { what: t('userSettings.createTokenFailed'), error: err });
      throw err;
    }
  };

  const date = (value: string | null, fallback: string) =>
    value ? new Date(value).toLocaleDateString(i18n.language) : fallback;
  const expired = (token: ApiToken) =>
    token.expiresAt !== null &&
    new Date(token.expiresAt).getTime() <= Date.now();

  return (
    <SettingsCard
      title={t('userSettings.apiTokensTitle')}
      description={t('userSettings.apiTokensDescription')}
    >
      <Typography variant="body2" component="div">
        {t('userSettings.apiTokensUsage')}
        <Box
          component="pre"
          sx={{
            mt: 1,
            p: 1,
            bgcolor: 'action.hover',
            borderRadius: 1,
            overflowX: 'auto',
            fontSize: '0.8rem',
          }}
        >
          {`curl -H "Authorization: Bearer mmu_pat_…" ${import.meta.env.VITE_BACKEND_URL}/auth/profile`}
        </Box>
        {swaggerUrl && (
          <Link href={swaggerUrl} target="_blank" rel="noopener noreferrer">
            {t('userSettings.apiDocs')}
          </Link>
        )}
      </Typography>

      {error ? (
        <Typography color="error">
          {t('userSettings.listTokensFailed')}
        </Typography>
      ) : !isLoading && tokens.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t('userSettings.noTokens')}
        </Typography>
      ) : (
        <TableContainer>
          <Table size="small" aria-label={t('userSettings.apiTokensTitle')}>
            <TableHead>
              <TableRow>
                <TableCell>{t('userSettings.tokenName')}</TableCell>
                <TableCell>{t('userSettings.tokenScope')}</TableCell>
                <TableCell>{t('userSettings.lastUsed')}</TableCell>
                <TableCell>{t('userSettings.expires')}</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {tokens.map((token) => (
                <TableRow key={token.id}>
                  <TableCell>
                    <Typography variant="body2">{token.name}</Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ fontFamily: 'monospace' }}
                    >
                      {token.prefix}…
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={t(
                        token.scope === 'write'
                          ? 'userSettings.scopeWrite'
                          : 'userSettings.scopeRead',
                      )}
                    />
                  </TableCell>
                  <TableCell>
                    {date(token.lastUsedAt, t('userSettings.never'))}
                  </TableCell>
                  <TableCell>
                    {expired(token) ? (
                      <Chip
                        size="small"
                        color="error"
                        label={t('userSettings.expired')}
                      />
                    ) : (
                      date(token.expiresAt, t('userSettings.never'))
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Button
                      size="small"
                      color="error"
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(token.id)}
                      aria-label={t('userSettings.revokeToken', {
                        name: token.name,
                      })}
                    >
                      {t('userSettings.revoke')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Stack direction="row" spacing={2}>
        <Button variant="contained" onClick={() => setCreating(true)}>
          {t('userSettings.newToken')}
        </Button>
        {tokens.length > 0 && (
          <Button color="error" onClick={() => setConfirmAll(true)}>
            {t('userSettings.revokeAll')}
          </Button>
        )}
      </Stack>

      <MMUModal width={520} openModal={creating} setOpenModal={setCreating}>
        <CreateApiTokenDialog
          onCreate={create}
          onClose={() => setCreating(false)}
        />
      </MMUModal>
      <MMUModal width={420} openModal={confirmAll} setOpenModal={setConfirmAll}>
        <Stack spacing={2}>
          <Typography>{t('userSettings.revokeAllConfirm')}</Typography>
          <Stack
            direction="row"
            spacing={2}
            sx={{ justifyContent: 'flex-end' }}
          >
            <Button onClick={() => setConfirmAll(false)}>
              {t('userSettings.cancel')}
            </Button>
            <Button
              variant="contained"
              color="error"
              disabled={revokeAll.isPending}
              onClick={() => revokeAll.mutate()}
            >
              {t('userSettings.revokeAll')}
            </Button>
          </Stack>
        </Stack>
      </MMUModal>
    </SettingsCard>
  );
};
