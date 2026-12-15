import { TFunction } from 'i18next';

/** The toast for a failed PATCH /users/update, by its HTTP status. */
export const updateErrorMessage = (t: TFunction, error: unknown): string => {
  const status = (error as { status?: number } | null)?.status;
  if (status === 409) return t('usernameAlreadyTaken');
  if (status === 401) return t('oldPasswordIncorrect');
  return t('toastErrorUpdateUser');
};
