import toast from 'react-hot-toast';
import type { CanvasListT } from '../component/CanvasListEditor.tsx';
import { ManifestSaveErrorDetails } from './ManifestSaveErrorDetails.tsx';

/** Errors shown in a toast; the rest are counted. */
const TOAST_MAX_ISSUES = 5;

/** Toast saying why a manifest save failed. */
export const toastManifestSaveError = (
  error: unknown,
  t: CanvasListT,
  fallback: string,
) =>
  toast.error(
    <ManifestSaveErrorDetails
      error={error}
      t={t}
      fallback={fallback}
      maxIssues={TOAST_MAX_ISSUES}
    />,
    { duration: 15_000 },
  );
