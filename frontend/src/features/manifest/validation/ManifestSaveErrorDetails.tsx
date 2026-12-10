import { Stack, Typography } from '@mui/material';
import type { CanvasListT } from '../component/CanvasListEditor.tsx';
import { ManifestIssueList } from './ManifestIssueList.tsx';
import { ManifestSaveError } from './manifestValidation.ts';

interface Props {
  error: unknown;
  t: CanvasListT;
  /** Shown when the server said nothing usable. */
  fallback: string;
  /** Lists at most this many errors. */
  maxIssues?: number;
}

/**
 * Why MMU refused a manifest: the IIIF errors when it is not valid
 * (MANIFEST_VALIDATION=reject), else the server's message, else `fallback`.
 */
export const ManifestSaveErrorDetails = ({
  error,
  t,
  fallback,
  maxIssues,
}: Props) => {
  if (error instanceof ManifestSaveError && error.validation) {
    const errors = error.validation.issues.filter(
      (issue) => issue.severity === 'error',
    );
    const shown = maxIssues === undefined ? errors : errors.slice(0, maxIssues);
    return (
      <Stack spacing={1} data-testid="manifest-save-error">
        <Typography variant="body2">{t('manifestIssues.refused')}</Typography>
        <ManifestIssueList issues={shown} t={t} errorsOnly />
        {shown.length < errors.length && (
          <Typography variant="body2">
            {t('manifestIssues.moreErrors', {
              count: errors.length - shown.length,
            })}
          </Typography>
        )}
      </Stack>
    );
  }
  const message =
    error instanceof ManifestSaveError && error.fromServer
      ? error.message
      : fallback;
  if (!message) return null;
  return (
    <Typography variant="body2" data-testid="manifest-save-error">
      {message}
    </Typography>
  );
};
