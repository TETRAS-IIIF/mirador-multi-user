import { FormEvent, useState } from 'react';
import { Button, Stack } from '@mui/material';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { useUpdateUser } from '../../utils/customHooks/useUpdateProfile.ts';
import { useAdminSettings } from '../../utils/customHooks/useAdminSettings.ts';
import { getSettingValue, SettingKeys } from '../../utils/utils.ts';
import {
  getPasswordMinLength,
  passwordPolicyError,
} from '../../utils/passwordPolicy.ts';
import { logoutEverywhere } from '../auth/api/logoutEverywhere.ts';
import { toastError } from '../../utils/toastError.tsx';
import { User } from '../auth/types/types.ts';
import { SettingsCard } from './SettingsCard.tsx';
import { PasswordField } from './PasswordField.tsx';
import { updateErrorMessage } from './updateErrorMessage.ts';
import { LoginHistoryCard } from './LoginHistoryCard.tsx';

const EMPTY = { current: '', next: '', confirm: '' };

const PasswordForm = ({ user }: { user: User }) => {
  const { t } = useTranslation();
  const { data: settings } = useAdminSettings();
  const minLength = getPasswordMinLength(settings);
  const updateUser = useUpdateUser();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState(EMPTY);

  const set = (field: keyof typeof EMPTY) => (value: string) =>
    setValues((prev) => ({ ...prev, [field]: value }));

  const validate = () => {
    const next = { ...EMPTY };
    if (!values.current) next.current = t('passwordIsEmpty');
    const policy = passwordPolicyError(values.next, minLength, user.mail);
    if (!values.next) next.next = t('passwordIsEmpty');
    else if (policy) next.next = t(policy, { min: minLength });
    if (values.next !== values.confirm) next.confirm = t('passwordMismatch');
    setErrors(next);
    return !next.current && !next.next && !next.confirm;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    updateUser.mutate(
      {
        oldPassword: values.current,
        newPassword: values.next,
        confirmPassword: values.confirm,
      },
      {
        onSuccess: () => {
          setValues(EMPTY);
          toast.success(t('userSettings.passwordChanged'));
        },
        onError: (error) => toast.error(updateErrorMessage(t, error)),
      },
    );
  };

  return (
    <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
      <PasswordField
        label={t('userSettings.currentPassword')}
        value={values.current}
        onChange={(e) => set('current')(e.target.value)}
        error={!!errors.current}
        helperText={errors.current}
        autoComplete="current-password"
      />
      <PasswordField
        label={t('newPassword')}
        value={values.next}
        onChange={(e) => set('next')(e.target.value)}
        error={!!errors.next}
        helperText={errors.next || t('passwordRule', { min: minLength })}
        autoComplete="new-password"
      />
      <PasswordField
        label={t('confirmPassword')}
        value={values.confirm}
        onChange={(e) => set('confirm')(e.target.value)}
        error={!!errors.confirm}
        helperText={errors.confirm}
        autoComplete="new-password"
      />
      <Stack direction="row">
        <Button
          type="submit"
          variant="contained"
          disabled={updateUser.isPending}
        >
          {t('userSettings.changePassword')}
        </Button>
      </Stack>
    </Stack>
  );
};

interface SecuritySectionProps {
  user: User;
}

/** Password (or the identity provider's page) and sessions. */
export const SecuritySection = ({ user }: SecuritySectionProps) => {
  const { t } = useTranslation();
  const { data: settings } = useAdminSettings();
  const allowClassic =
    getSettingValue(SettingKeys.CLASSIC_AUTHENTICATION, settings) === 'true';
  const oidc =
    getSettingValue(SettingKeys.OPENID_CONNECTION, settings) === 'true';
  const accountManagementUrl = import.meta.env.VITE_ACCOUNT_MANAGEMENT_URL;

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

  return (
    <Stack spacing={3}>
      {allowClassic && (
        <SettingsCard
          title={t('userSettings.passwordTitle')}
          description={t('userSettings.passwordDescription')}
        >
          <PasswordForm user={user} />
        </SettingsCard>
      )}
      {oidc && accountManagementUrl && (
        <SettingsCard
          title={t('account_management')}
          description={t('userSettings.identityProviderDescription')}
        >
          <Stack direction="row">
            <Button
              variant="outlined"
              href={accountManagementUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('account_management')}
            </Button>
          </Stack>
        </SettingsCard>
      )}
      <LoginHistoryCard />
      <SettingsCard
        title={t('userSettings.sessionsTitle')}
        description={t('userSettings.sessionsDescription')}
      >
        <Stack direction="row">
          <Button variant="outlined" onClick={handleLogoutEverywhere}>
            {t('logoutEverywhere')}
          </Button>
        </Stack>
      </SettingsCard>
    </Stack>
  );
};
