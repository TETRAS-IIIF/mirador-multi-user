import { usePasswordMinLength } from '../../../utils/passwordPolicy.ts';
import { Button, Grid, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import FormField from '../../../components/elements/FormField.tsx';
import { useRegister } from '../../../utils/auth.tsx';
import { errorStatus } from '../../../utils/errorMessage.ts';
import { toastError } from '../../../utils/toastError.tsx';
import { useForm } from 'react-hook-form';
import { makeUserSchema, RegisterFormData } from '../../auth/types/types.ts';
import { zodResolver } from '@hookform/resolvers/zod';
import { RegisterCredentialsDTO } from '../../auth/api/register.ts';
import toast from 'react-hot-toast';
import { Dispatch, SetStateAction, useMemo } from 'react';

interface ICreateUserFormProps {
  setopenAddUserModal: Dispatch<SetStateAction<boolean>>;
}

export const CreateUserForm = ({
  setopenAddUserModal,
}: ICreateUserFormProps) => {
  const { t } = useTranslation();
  const passwordMinLength = usePasswordMinLength();
  const userSchema = useMemo(
    () => makeUserSchema(passwordMinLength, t),
    [passwordMinLength, t],
  );
  const { mutateAsync: createUser } = useRegister();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(userSchema),
  });

  const onSubmit = async (data: RegisterCredentialsDTO) => {
    try {
      await createUser(data, {
        onSuccess: () => {
          toast.success(t('accountCreated'));
          setopenAddUserModal(false);
        },
      });
    } catch (error: unknown) {
      console.error('error', error);
      if (errorStatus(error) === 409) {
        return toast.error(t('user_already_exists'));
      }
      // The form keeps what was typed.
      toastError(t, {
        what: t('accountCreateFailed'),
        error,
        inputKept: true,
      });
    }
  };

  return (
    <Grid container wrap="nowrap" spacing={2} sx={{ flexDirection: 'column' }}>
      <Grid>
        <Typography variant="h6">{t('create_user_form')}</Typography>
      </Grid>
      <form>
        <Grid
          container
          spacing={2}
          sx={{
            flexDirection: 'column',
            justifyContent: 'center',
            maxWidth: '1000px',
          }}
        >
          <Grid>
            <FormField
              type="mail"
              placeholder={t('mail')}
              name="mail"
              required={true}
              register={register}
              error={errors.mail}
            />
          </Grid>
          <Grid>
            <FormField
              type="text"
              placeholder={t('name')}
              name="name"
              required={true}
              register={register}
              error={errors.name}
            />
          </Grid>
          <Grid>
            <FormField
              type="password"
              placeholder={t('password')}
              name="password"
              helperText={t('passwordRule', { min: passwordMinLength })}
              register={register}
              required={true}
              error={errors.password}
            />
          </Grid>
          <Grid>
            <FormField
              type="password"
              placeholder={t('confirmPassword')}
              name="confirmPassword"
              register={register}
              required={true}
              error={errors.confirmPassword}
            />
          </Grid>
          <Grid container>
            <Button
              type="submit"
              variant="contained"
              color="primary"
              onClick={handleSubmit(onSubmit)}
            >
              {t('submit')}
            </Button>
          </Grid>
        </Grid>
      </form>
    </Grid>
  );
};
