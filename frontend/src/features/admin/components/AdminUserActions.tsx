import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { User } from '../../auth/types/types.ts';
import { initiateImpersonation } from '../api/initiateImpersonation.ts';
import { validateUser } from '../api/validateUser.ts';
import { adminUserAction } from '../api/adminUsers.ts';
import { deleteAccount } from '../../auth/api/deleteAccount.ts';
import { toastError } from '../../../utils/toastError.tsx';

interface AdminUserActionsProps {
  user: User;
  /** The admin looking at their own account: no impersonation, no deletion. */
  isSelf: boolean;
  /** Reloads the user after a change. */
  onChanged: () => void;
  /** After the account is deleted. */
  onDeleted: () => void;
}

/** What an admin can do to one account, on its detail page. */
export const AdminUserActions = ({
  user,
  isSelf,
  onChanged,
  onDeleted,
}: AdminUserActionsProps) => {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<'suspend' | 'delete' | null>(null);
  const [typedMail, setTypedMail] = useState('');
  const [busy, setBusy] = useState(false);
  const suspended = Boolean(user.suspendedAt);
  const toValidate = !user.isEmailConfirmed || !user.termsValidatedAt;

  /** Runs an action, says how it went, and reloads the user. */
  const run = async (
    action: () => Promise<unknown>,
    success: string,
    failure: string,
  ) => {
    setBusy(true);
    try {
      await action();
      toast.success(t(success));
      onChanged();
    } catch (error) {
      console.error(`Admin action failed: ${failure}`, error);
      toastError(t, {
        what: t(failure),
        error,
        retry: () => run(action, success, failure),
      });
    } finally {
      setBusy(false);
    }
  };

  async function impersonateUser() {
    try {
      await initiateImpersonation(user.id);
    } catch (error) {
      console.error('Failed to initiate impersonation', error);
      toastError(t, {
        what: t('impersonateFailed'),
        error,
        retry: impersonateUser,
      });
    }
  }

  const closeDialog = () => {
    setConfirm(null);
    setTypedMail('');
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      if (await deleteAccount(user.id)) {
        toast.success(t('confirm_delete_account'));
        closeDialog();
        onDeleted();
      } else {
        toast.error(t('admin_user_delete_failed'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
        <Button
          variant="contained"
          onClick={impersonateUser}
          disabled={isSelf || suspended}
        >
          {t('impersonate')}
        </Button>
        <Button
          variant="outlined"
          disabled={!toValidate || busy}
          onClick={() =>
            run(
              () => validateUser(user.id),
              'userValidated',
              'userValidationFail',
            )
          }
        >
          {t('validate_user')}
        </Button>
        <Button
          variant="outlined"
          disabled={!toValidate || busy}
          onClick={() =>
            run(
              () => adminUserAction(user.id, 'resend-confirmation'),
              'admin_user_confirmation_sent',
              'admin_user_confirmation_failed',
            )
          }
        >
          {t('admin_user_resend_confirmation')}
        </Button>
        <Button
          variant="outlined"
          disabled={busy}
          onClick={() =>
            run(
              () => adminUserAction(user.id, 'password-reset'),
              'admin_user_reset_sent',
              'admin_user_reset_failed',
            )
          }
        >
          {t('admin_user_send_reset')}
        </Button>
      </Stack>
      <Typography variant="subtitle2" color="error">
        {t('admin_user_danger_zone')}
      </Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
        {suspended ? (
          <Button
            variant="outlined"
            color="warning"
            disabled={busy}
            onClick={() =>
              run(
                () => adminUserAction(user.id, 'reactivate'),
                'admin_user_reactivated',
                'admin_user_reactivate_failed',
              )
            }
          >
            {t('admin_user_reactivate')}
          </Button>
        ) : (
          <Button
            variant="outlined"
            color="warning"
            disabled={user._isAdmin || busy}
            title={user._isAdmin ? t('admin_user_admin_not_suspendable') : ''}
            onClick={() => setConfirm('suspend')}
          >
            {t('admin_user_suspend')}
          </Button>
        )}
        <Button
          variant="contained"
          color="error"
          disabled={isSelf || busy}
          onClick={() => setConfirm('delete')}
        >
          {t('delete_user')}
        </Button>
      </Stack>

      <Dialog open={confirm === 'suspend'} onClose={closeDialog}>
        <DialogTitle>
          {t('admin_user_suspend_title', { mail: user.mail })}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t('admin_user_suspend_explain')}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog}>{t('cancel')}</Button>
          <Button
            color="warning"
            variant="contained"
            loading={busy}
            onClick={async () => {
              await run(
                () => adminUserAction(user.id, 'suspend'),
                'admin_user_suspend_done',
                'admin_user_suspend_failed',
              );
              closeDialog();
            }}
          >
            {t('admin_user_suspend')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirm === 'delete'} onClose={closeDialog}>
        <DialogTitle>
          {t('admin_user_delete_title', { mail: user.mail })}
        </DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ marginBottom: 2 }}>
            {t('admin_user_delete_explain', {
              projects: user.projectCount ?? 0,
              manifests: user.manifestCount ?? 0,
              media: user.mediaCount ?? 0,
            })}
          </DialogContentText>
          <TextField
            fullWidth
            autoFocus
            size="small"
            label={t('admin_user_delete_type_mail')}
            value={typedMail}
            onChange={(event) => setTypedMail(event.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog}>{t('cancel')}</Button>
          <Button
            color="error"
            variant="contained"
            loading={busy}
            disabled={typedMail.trim() !== user.mail}
            onClick={handleDelete}
          >
            {t('deleteDefinitely')}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};
