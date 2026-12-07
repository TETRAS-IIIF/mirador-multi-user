import { Button, Stack, Typography } from '@mui/material';
import toast from 'react-hot-toast';

/** Long enough to reach the button. */
const DURATION_MS = 10000;

/**
 * The notification at the end of a background job: how it ended, what it
 * cost, and (when it wrote drafts) a button opening them for review.
 */
export function showJobDoneToast({
  message,
  success,
  reviewLabel,
  onReview,
}: {
  message: string;
  success: boolean;
  reviewLabel: string;
  /** Opens the job's drafts; no button without it. */
  onReview?: () => void;
}) {
  if (!onReview) {
    if (success) toast.success(message);
    else toast(message);
    return;
  }
  const show = success ? toast.success : toast;
  show(
    (shown) => (
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center' }}
        data-testid="assistant-job-done-toast"
      >
        <Typography variant="body2">{message}</Typography>
        <Button
          size="small"
          sx={{ flex: 'none' }}
          onClick={() => {
            toast.dismiss(shown.id);
            onReview();
          }}
        >
          {reviewLabel}
        </Button>
      </Stack>
    ),
    { duration: DURATION_MS },
  );
}
