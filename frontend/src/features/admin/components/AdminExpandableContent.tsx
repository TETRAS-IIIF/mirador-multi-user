import { useTranslation } from 'react-i18next';
import { Button, Grid } from '@mui/material';
import { initiateImpersonation } from '../api/initiateImpersonation.ts';
import { validateUser } from '../api/validateUser.ts';
import { toastError } from '../../../utils/toastError.tsx';
import toast from 'react-hot-toast';

interface RowProps {
  id: number;
  /** The account's mail or terms of use still need validating. */
  canValidate: boolean;
  setConfirmDeleteUserModal: (userId: number) => void;
  /** Reloads the users list after a change. */
  onUserChanged: () => void;
}

export function AdminExpandableContent({
  id,
  canValidate,
  setConfirmDeleteUserModal,
  onUserChanged,
}: RowProps) {
  const { t } = useTranslation();

  async function impersonateUser() {
    try {
      await initiateImpersonation(id);
    } catch (error) {
      console.error('Failed to initiate impersonation', error);
      toastError(t, {
        what: t('impersonateFailed'),
        error,
        retry: impersonateUser,
      });
    }
  }

  async function handleValidateUser() {
    try {
      await validateUser(id);
      toast.success(t('userValidated'));
      onUserChanged();
    } catch (error) {
      console.error('Failed to validate user', error);
      toastError(t, {
        what: t('userValidationFail'),
        error,
        retry: handleValidateUser,
      });
    }
  }

  return (
    <Grid container spacing={2} sx={{ flexDirection: 'row', padding: 1 }}>
      <Grid>
        <Button variant="contained" color="primary" onClick={impersonateUser}>
          {t('impersonate')}
        </Button>
      </Grid>
      <Grid>
        <Button
          variant="contained"
          color="primary"
          onClick={handleValidateUser}
          disabled={!canValidate}
        >
          {t('validate_user')}
        </Button>
      </Grid>
      <Grid>
        <Button
          color="error"
          variant="contained"
          onClick={() => setConfirmDeleteUserModal(id)}
        >
          {t('delete_user')}
        </Button>
      </Grid>
    </Grid>
  );
}
