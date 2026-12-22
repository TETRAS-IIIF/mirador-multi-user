import toast from 'react-hot-toast';
import { Box, Button, Stack, Typography } from '@mui/material';
import { settingsTabPath } from '../routes/appPaths.ts';
import { canRetry, errorKind, errorMessage, ErrorT } from './errorMessage.ts';

export type ToastErrorOptions = {
  /** What failed, e.g. "The snapshot could not be created." */
  what: string;
  error: unknown;
  /** Repeats the action; shown only when repeating it can help. */
  retry?: () => unknown;
  /** The user's input is still there (form left open). */
  inputKept?: boolean;
  /** Same id → one toast, replaced instead of stacked. */
  id?: string;
};

/** Where the app signs the user out and back to the login page. */
const signInAgain = () =>
  window.location.assign(`${window.location.origin}/disconnect`);

/**
 * Error toast saying what failed and what to do next, with the matching
 * button: Retry, Sign in again (401), See my plan (402)
 * or Reload (404/409).
 */
export const toastError = (
  t: ErrorT,
  { what, error, retry, inputKept, id }: ToastErrorOptions,
) => {
  const kind = errorKind(error);
  return toast.error(
    (item) => {
      const act = (fn: () => unknown) => () => {
        toast.dismiss(item.id);
        fn();
      };
      return (
        <Box data-testid="error-toast">
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {what}
          </Typography>
          <Typography variant="body2">
            {errorMessage(error, t)}
            {inputKept ? ` ${t('requestError.inputKept')}` : ''}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
            {retry && canRetry(error) && (
              <Button size="small" variant="outlined" onClick={act(retry)}>
                {t('retry')}
              </Button>
            )}
            {kind === 'signedOut' && (
              <Button size="small" variant="outlined" onClick={act(signInAgain)}>
                {t('requestError.signIn')}
              </Button>
            )}
            {kind === 'planLimit' && (
              <Button
                size="small"
                variant="outlined"
                onClick={act(() =>
                  window.location.assign(settingsTabPath('plan')),
                )}
              >
                {t('requestError.seePlan')}
              </Button>
            )}
            {(kind === 'notFound' || kind === 'conflict') && (
              <Button
                size="small"
                variant="outlined"
                onClick={act(() => window.location.reload())}
              >
                {t('requestError.reload')}
              </Button>
            )}
          </Stack>
        </Box>
      );
    },
    { duration: 10_000, ...(id ? { id } : {}) },
  );
};
