import { Component, ErrorInfo, ReactNode } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** When it changes (another page is opened), the children are tried again. */
  resetKey?: string;
}

interface ErrorBoundaryState {
  error: unknown;
  hasError: boolean;
}

/**
 * Shows a message instead of its children when one of them crashes while
 * rendering, and leaves the rest of the app usable. It doesn't catch errors
 * of event handlers or requests: those show their own message.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: undefined, hasError: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error, hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('A part of the page crashed', error, info.componentStack);
  }

  componentDidUpdate(previous: ErrorBoundaryProps) {
    if (this.state.hasError && previous.resetKey !== this.props.resetKey) {
      this.retry();
    }
  }

  retry = () => this.setState({ error: undefined, hasError: false });

  render() {
    return this.state.hasError ? (
      <CrashMessage error={this.state.error} onRetry={this.retry} />
    ) : (
      this.props.children
    );
  }
}

function CrashMessage({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
      <Alert severity="error" sx={{ maxWidth: 600 }}>
        <Typography>{t('crash.text')}</Typography>
        <Typography variant="body2" sx={{ my: 1, overflowWrap: 'anywhere' }}>
          {t('crash.details', {
            message: error instanceof Error ? error.message : String(error),
            interpolation: { escapeValue: false },
          })}
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="contained" size="small" onClick={onRetry}>
            {t('crash.retry')}
          </Button>
          <Button
            variant="outlined"
            size="small"
            onClick={() => window.location.reload()}
          >
            {t('crash.reload')}
          </Button>
        </Stack>
      </Alert>
    </Box>
  );
}
