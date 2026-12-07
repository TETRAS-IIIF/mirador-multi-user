import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  IconButton,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { useUser } from '../../utils/auth.tsx';
import { useUpdateUser } from '../../utils/customHooks/useUpdateProfile.ts';
import { getSettingValue, SettingKeys } from '../../utils/utils.ts';
import {
  getPasswordMinLength,
  passwordPolicyError,
} from '../../utils/passwordPolicy.ts';
import { useAdminSettings } from '../../utils/customHooks/useAdminSettings.ts';

export const ProfileUpdateForm = () => {
  const user = useUser();
  const { data: settings } = useAdminSettings();

  const allowClassic =
    getSettingValue(SettingKeys.CLASSIC_AUTHENTICATION, settings) === 'true';
  const { t } = useTranslation();
  const passwordMinLength = getPasswordMinLength(settings);
  const [formValues, setFormValues] = useState({
    name: '',
    mail: '',
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState({
    oldPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [errors, setErrors] = useState({
    name: '',
    mail: '',
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const updateUserMutation = useUpdateUser();
  // Changing the mail needs the current password, like a password change.
  const mailChanged = !!user.data && formValues.mail.trim() !== user.data.mail;
  useEffect(() => {
    setFormValues((prev) => ({
      ...prev,
      name: user.data!.name,
      mail: user.data!.mail,
    }));
  }, [user.data]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;

    setFormValues((prev) => ({ ...prev, [name]: value }));
  };

  const validateForm = () => {
    let valid = true;
    const newErrors = {
      name: '',
      mail: '',
      oldPassword: '',
      newPassword: '',
      confirmPassword: '',
    };

    if (
      formValues.mail.trim() &&
      !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(formValues.mail)
    ) {
      newErrors.mail = t('mailIsNotValid');
      valid = false;
    }

    if (
      formValues.oldPassword.length > 0 &&
      formValues.newPassword.length === 0 &&
      !mailChanged
    ) {
      newErrors.newPassword = t('passwordIsEmpty');
      valid = false;
    }

    if (
      formValues.oldPassword.length < 1 &&
      formValues.newPassword.length > 0
    ) {
      newErrors.oldPassword = t('passwordIsEmpty');
      valid = false;
    }

    if (mailChanged && formValues.oldPassword.length < 1) {
      newErrors.oldPassword = t('currentPasswordRequiredForMail');
      valid = false;
    }

    const policyError = formValues.newPassword
      ? passwordPolicyError(
          formValues.newPassword,
          passwordMinLength,
          formValues.mail || user.data?.mail,
        )
      : null;
    if (policyError) {
      newErrors.newPassword = t(policyError, { min: passwordMinLength });
      valid = false;
    }

    if (formValues.newPassword !== formValues.confirmPassword) {
      newErrors.confirmPassword = t('passwordMismatch');
      valid = false;
    }

    setErrors(newErrors);
    return valid;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (validateForm()) {
      updateUserMutation.mutate(formValues, {
        onSuccess: (data) => {
          toast.success(
            t(
              data?.mailConfirmationRequired
                ? 'userUpdatedConfirmNewMail'
                : 'userSuccessfullyUpdated',
            ),
          );
        },
        onError: (error: any) => {
          if (error?.status === 409) {
            toast.error(t('usernameAlreadyTaken'));
          } else if (error?.status === 401) {
            toast.error(t('oldPasswordIncorrect'));
          } else {
            toast.error(t('toastErrorUpdateUser'));
          }
        },
      });
    }
  };
  const togglePasswordVisibility = (field: keyof typeof showPassword) => {
    setShowPassword((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  return (
    <Box
      component="form"
      onSubmit={handleSubmit}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        width: '40%',
        maxWidth: '400px',
      }}
    >
      <Typography variant="h5" sx={{ mb: 3 }}>
        {t('UpdateProfile')}
      </Typography>

      <TextField
        slotProps={{
          htmlInput: {
            maxLength: 255,
          },
        }}
        label={t('name')}
        name="name"
        value={formValues.name}
        onChange={handleChange}
        error={!!errors.name}
        helperText={errors.name}
        fullWidth
        sx={{ mb: 2 }}
      />

      <TextField
        slotProps={{
          htmlInput: {
            maxLength: 255,
          },
        }}
        label={t('mail')}
        name="mail"
        type="mail"
        value={formValues.mail}
        onChange={handleChange}
        error={!!errors.mail}
        helperText={errors.mail}
        fullWidth
        sx={{ mb: 2 }}
      />
      {(allowClassic || mailChanged) && (
        <TextField
          label={t('oldPassword')}
          name="oldPassword"
          type={showPassword.oldPassword ? 'text' : 'password'}
          value={formValues.oldPassword}
          onChange={handleChange}
          error={!!errors.oldPassword}
          helperText={errors.oldPassword}
          fullWidth
          sx={{ mb: 2 }}
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    onClick={() => togglePasswordVisibility('oldPassword')}
                    edge="end"
                  >
                    {showPassword.oldPassword ? (
                      <VisibilityOff />
                    ) : (
                      <Visibility />
                    )}
                  </IconButton>
                </InputAdornment>
              ),
            },
            htmlInput: { maxLength: 255 },
          }}
        />
      )}
      {allowClassic && (
        <>
          <TextField
            label={t('newPassword')}
            name="newPassword"
            type={showPassword.newPassword ? 'text' : 'password'}
            value={formValues.newPassword}
            onChange={handleChange}
            error={!!errors.newPassword}
            helperText={
              errors.newPassword ||
              t('passwordRule', { min: passwordMinLength })
            }
            fullWidth
            sx={{ mb: 2 }}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={() => togglePasswordVisibility('newPassword')}
                      edge="end"
                    >
                      {showPassword.newPassword ? (
                        <VisibilityOff />
                      ) : (
                        <Visibility />
                      )}
                    </IconButton>
                  </InputAdornment>
                ),
              },
              htmlInput: { maxLength: 255 },
            }}
          />

          <TextField
            label={t('confirmPassword')}
            name="confirmPassword"
            type={showPassword.confirmPassword ? 'text' : 'password'}
            value={formValues.confirmPassword}
            onChange={handleChange}
            error={!!errors.confirmPassword}
            helperText={errors.confirmPassword}
            fullWidth
            sx={{ mb: 2 }}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={() =>
                        togglePasswordVisibility('confirmPassword')
                      }
                      edge="end"
                    >
                      {showPassword.confirmPassword ? (
                        <VisibilityOff />
                      ) : (
                        <Visibility />
                      )}
                    </IconButton>
                  </InputAdornment>
                ),
              },
              htmlInput: { maxLength: 255 },
            }}
          />
        </>
      )}

      <Button
        type="submit"
        variant="contained"
        color="primary"
        fullWidth
        sx={{ mt: 2 }}
      >
        {t('saveChanges')}
      </Button>
    </Box>
  );
};
