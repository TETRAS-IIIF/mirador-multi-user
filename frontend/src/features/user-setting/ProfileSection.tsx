import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button, Stack, TextField } from '@mui/material';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { User } from '../auth/types/types.ts';
import { useUpdateUser } from '../../utils/customHooks/useUpdateProfile.ts';
import LanguageSelector from '../translation/LanguageSelector.tsx';
import { SettingsCard } from './SettingsCard.tsx';
import { PasswordField } from './PasswordField.tsx';
import { updateErrorMessage } from './updateErrorMessage.ts';

const MAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

interface ProfileSectionProps {
  user: User;
}

/** Name, email and language. */
export const ProfileSection = ({ user }: ProfileSectionProps) => {
  const { t } = useTranslation();
  const updateUser = useUpdateUser();
  const [name, setName] = useState(user.name);
  const [mail, setMail] = useState(user.mail);
  const [currentPassword, setCurrentPassword] = useState('');
  const [errors, setErrors] = useState({ name: '', mail: '', password: '' });

  useEffect(() => {
    setName(user.name);
    setMail(user.mail);
  }, [user.name, user.mail]);

  // Changing the mail needs the current password (it is the way back into
  // the account).
  const mailChanged = mail.trim() !== user.mail;
  const changed = name.trim() !== user.name || mailChanged;

  const validate = () => {
    const next = { name: '', mail: '', password: '' };
    if (!name.trim()) next.name = t('userSettings.nameRequired');
    if (!MAIL_PATTERN.test(mail.trim())) next.mail = t('mailIsNotValid');
    if (mailChanged && !currentPassword) {
      next.password = t('currentPasswordRequiredForMail');
    }
    setErrors(next);
    return !next.name && !next.mail && !next.password;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    updateUser.mutate(
      {
        name: name.trim(),
        mail: mail.trim(),
        ...(mailChanged && { oldPassword: currentPassword }),
      },
      {
        onSuccess: (data) => {
          setCurrentPassword('');
          toast.success(
            t(
              data?.mailConfirmationRequired
                ? 'userUpdatedConfirmNewMail'
                : 'userSuccessfullyUpdated',
            ),
          );
        },
        onError: (error) => toast.error(updateErrorMessage(t, error)),
      },
    );
  };

  return (
    <Stack spacing={3}>
      <SettingsCard title={t('userSettings.profileTitle')}>
        {!user.isEmailConfirmed && (
          <Alert severity="info">{t('userSettings.mailNotConfirmed')}</Alert>
        )}
        <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
          <TextField
            label={t('name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={!!errors.name}
            helperText={errors.name}
            fullWidth
            slotProps={{ htmlInput: { maxLength: 255 } }}
          />
          <TextField
            label={t('mail')}
            type="email"
            value={mail}
            onChange={(e) => setMail(e.target.value)}
            error={!!errors.mail}
            helperText={errors.mail}
            fullWidth
            slotProps={{ htmlInput: { maxLength: 255 } }}
          />
          {mailChanged && (
            <PasswordField
              label={t('userSettings.currentPassword')}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              error={!!errors.password}
              helperText={
                errors.password || t('userSettings.currentPasswordForMail')
              }
            />
          )}
          <Stack direction="row">
            <Button
              type="submit"
              variant="contained"
              disabled={!changed || updateUser.isPending}
            >
              {t('saveChanges')}
            </Button>
          </Stack>
        </Stack>
      </SettingsCard>
      <SettingsCard
        title={t('changeLanguage')}
        description={t('userSettings.languageDescription')}
      >
        <Stack direction="row">
          <LanguageSelector userId={user.id} />
        </Stack>
      </SettingsCard>
    </Stack>
  );
};
