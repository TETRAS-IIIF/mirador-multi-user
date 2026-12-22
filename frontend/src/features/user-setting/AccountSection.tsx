import { useState } from 'react';
import { Button, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { User } from '../auth/types/types.ts';
import { deleteAccount } from '../auth/api/deleteAccount.ts';
import { isAssistantEnabled, removeAllProviderKeys } from '../assistant/api.ts';
import { toastError } from '../../utils/toastError.tsx';
import { MMUModal } from '../../components/elements/modal.tsx';
import { SettingsCard } from './SettingsCard.tsx';
import { downloadMyData } from './api/exportData.ts';
import { HttpError } from '../../utils/errorMessage.ts';

const DeleteAccountDialog = ({
  user,
  onClose,
}: {
  user: User;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const confirmed = typed.trim().toLowerCase() === user.mail.toLowerCase();

  const handleDelete = async () => {
    setPending(true);
    let error: unknown = null;
    // The assistant keeps the user's API keys in its own database. It needs
    // the session, so this comes first; it must not block the deletion.
    if (isAssistantEnabled()) {
      await removeAllProviderKeys().catch(() => undefined);
    }
    const deleted = await deleteAccount(user.id).catch((e) => {
      error = e;
      return false;
    });
    if (deleted) {
      window.location.reload();
      return;
    }
    setPending(false);
    toastError(t, {
      what: t('deleteAccountFailed'),
      error,
      retry: handleDelete,
    });
  };

  return (
    <Stack spacing={2}>
      <Typography variant="h6" color="error">
        {t('DeleteAccount')}
      </Typography>
      <Typography>{t('userSettings.deleteAccountConsequences')}</Typography>
      <TextField
        label={t('userSettings.typeMailToConfirm', { mail: user.mail })}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        fullWidth
        autoComplete="off"
      />
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'flex-end' }}>
        <Button onClick={onClose}>{t('userSettings.cancel')}</Button>
        <Button
          variant="contained"
          color="error"
          disabled={!confirmed || pending}
          onClick={handleDelete}
        >
          {t('deleteDefinitely')}
        </Button>
      </Stack>
    </Stack>
  );
};

interface AccountSectionProps {
  user: User;
}

/** Account dates, terms, and account deletion. */
export const AccountSection = ({ user }: AccountSectionProps) => {
  const { t, i18n } = useTranslation();
  const [openDelete, setOpenDelete] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadMyData();
    } catch (error) {
      toastError(t, {
        what: t(
          error instanceof HttpError && error.status === 429
            ? 'userSettings.exportAlreadyRunning'
            : 'userSettings.exportFailed',
        ),
        error,
        retry: handleExport,
      });
    } finally {
      setExporting(false);
    }
  };
  const formatDate = (date: Date | string) =>
    new Date(date).toLocaleDateString(i18n.language);

  return (
    <Stack spacing={3}>
      <SettingsCard title={t('userSettings.accountInfoTitle')}>
        <Typography variant="body2">
          {t('userSettings.memberSince', { date: formatDate(user.createdAt) })}
        </Typography>
        {user.termsValidatedAt && (
          <Typography variant="body2">
            {t('userSettings.termsAccepted', {
              date: formatDate(user.termsValidatedAt),
            })}
          </Typography>
        )}
      </SettingsCard>
      <SettingsCard
        title={t('userSettings.exportTitle')}
        description={t('userSettings.exportDescription')}
      >
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Button
            variant="outlined"
            onClick={handleExport}
            disabled={exporting}
          >
            {t('userSettings.exportButton')}
          </Button>
          {exporting && (
            <Typography variant="body2" color="text.secondary">
              {t('userSettings.exporting')}
            </Typography>
          )}
        </Stack>
      </SettingsCard>
      <SettingsCard
        title={t('userSettings.dangerZone')}
        description={t('userSettings.deleteAccountDescription')}
        danger
      >
        <Stack direction="row">
          <Button
            variant="outlined"
            color="error"
            onClick={() => setOpenDelete(true)}
          >
            {t('DeleteAccount')}
          </Button>
        </Stack>
      </SettingsCard>
      <MMUModal width={480} openModal={openDelete} setOpenModal={setOpenDelete}>
        <DeleteAccountDialog user={user} onClose={() => setOpenDelete(false)} />
      </MMUModal>
    </Stack>
  );
};
