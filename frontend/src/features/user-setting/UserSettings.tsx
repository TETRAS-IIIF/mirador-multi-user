import { Button, Grid, TextField, Typography } from '@mui/material';
import storage from '../../utils/storage.ts';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { ModalButton } from '../../components/elements/ModalButton.tsx';
import toast from 'react-hot-toast';
import { toastError } from '../../utils/toastError.tsx';
import { User } from '../auth/types/types.ts';
import { ProfileUpdateForm } from './ProfileUpdateFom.tsx';
import { deleteAccount } from '../auth/api/deleteAccount.ts';
import { logoutEverywhere } from '../auth/api/logoutEverywhere.ts';
import { useState } from 'react';
import { ModalConfirmDelete } from '../projects/components/ModalConfirmDelete.tsx';
import { MMUModal } from '../../components/elements/modal.tsx';
import { useTranslation } from 'react-i18next';
import LanguageSelector from '../translation/LanguageSelector.tsx';
import { useAdminSettings } from '../../utils/customHooks/useAdminSettings.ts';
import { getSettingValue, SettingKeys } from '../../utils/utils.ts';

interface IUserSettingsProps {
  user: User;
}

export const UserSettings = ({ user }: IUserSettingsProps) => {
  const [openDeleteModal, setOpenDeleteModal] = useState(false);
  const { data: settings } = useAdminSettings();

  const oidcConnect =
    getSettingValue(SettingKeys.OPENID_CONNECTION, settings) === 'true';
  const { t } = useTranslation();

  const token = storage.getToken();

  const HandleCopyToClipBoard = async () => {
    await navigator.clipboard.writeText(token);
    toast.success(t('tokenCopiedToast'));
  };

  const handleDeleteAccount = async () => {
    let error: unknown = null;
    const responseDelete = await deleteAccount(user.id).catch((e) => {
      error = e;
      return false;
    });
    if (responseDelete) {
      window.location.reload();
      return;
    }
    toastError(t, {
      what: t('deleteAccountFailed'),
      error,
      retry: handleDeleteAccount,
    });
  };

  const handleLogoutEverywhere = async () => {
    try {
      await logoutEverywhere();
    } catch (error) {
      console.error(error);
      toastError(t, {
        what: t('logoutEverywhereError'),
        error,
        retry: handleLogoutEverywhere,
      });
    }
  };

  const handleConfirmDeleteItemModal = () => {
    setOpenDeleteModal(!openDeleteModal);
  };

  const redirectToSubscriptionDashboard = () => {
    window.open(import.meta.env.VITE_EXTERNAL_DASHBOARD_URL, '_blank');
  };
  const redirectToAccountManagement = () => {
    window.open(import.meta.env.VITE_ACCOUNT_MANAGEMENT_URL, '_blank');
  };

  return (
    <Grid container sx={{ flexDirection: 'column', padding: 2 }}>
      <Grid
        container
        spacing={2}
        direction={'row'}
        size={12}
        sx={{
          alignItems: 'center',
          padding: 1,
        }}
      >
        <Grid size={10}>
          <TextField
            label={t('labelApiToken')}
            disabled
            fullWidth
            helperText={t('helperTextApiToken')}
            defaultValue={token}
            slotProps={{
              htmlInput: { maxLength: 255 },
            }}
          />
        </Grid>
        <Grid>
          <ModalButton
            tooltipButton={t('tooltipButtonToken')}
            onClickFunction={HandleCopyToClipBoard}
            disabled={false}
            icon={<ContentCopyIcon />}
          />
        </Grid>
      </Grid>
      <Grid
        container
        spacing={2}
        size={12}
        sx={{ flexDirection: 'column', justifyContent: 'center' }}
      >
        {oidcConnect && (
          <Grid container>
            {import.meta.env.VITE_EXTERNAL_DASHBOARD_URL && (
              <Grid>
                <Button
                  variant={'contained'}
                  onClick={redirectToSubscriptionDashboard}
                >
                  {t('subscription_dashboard')}
                </Button>
              </Grid>
            )}
            {import.meta.env.VITE_ACCOUNT_MANAGEMENT_URL && (
              <Grid>
                <Button
                  variant={'contained'}
                  onClick={redirectToAccountManagement}
                >
                  {t('account_management')}
                </Button>
              </Grid>
            )}
          </Grid>
        )}
        <Grid>
          <Grid>
            <Typography variant="h5">{t('changeLanguage')}</Typography>
          </Grid>
          <Grid>
            <LanguageSelector userId={user.id} />
          </Grid>
        </Grid>
        <Grid>
          <ProfileUpdateForm />
        </Grid>
        <Grid>
          <Button variant="outlined" onClick={handleLogoutEverywhere}>
            {t('logoutEverywhere')}
          </Button>
        </Grid>
        <Grid spacing={2}>
          <Button
            variant="contained"
            color="error"
            onClick={handleConfirmDeleteItemModal}
          >
            {t('DeleteAccount')}
          </Button>
        </Grid>
        <MMUModal
          width={400}
          openModal={openDeleteModal}
          setOpenModal={handleConfirmDeleteItemModal}
        >
          <ModalConfirmDelete
            deleteItem={handleDeleteAccount}
            itemId={user.id}
            content={t('deleteConfirmation', {
              itemName: t('yourAccount'),
            })}
            buttonLabel={t('deleteDefinitely')}
          />
        </MMUModal>
      </Grid>
    </Grid>
  );
};
