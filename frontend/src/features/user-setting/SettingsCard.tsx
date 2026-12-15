import { ReactNode } from 'react';
import { Paper, Stack, Typography } from '@mui/material';

interface SettingsCardProps {
  title: string;
  description?: ReactNode;
  /** Red outline, for actions that cannot be undone. */
  danger?: boolean;
  children?: ReactNode;
}

/** One block of the settings page: a title, a short explanation, its fields. */
export const SettingsCard = ({
  title,
  description,
  danger = false,
  children,
}: SettingsCardProps) => (
  <Paper
    component="section"
    aria-label={title}
    variant="outlined"
    sx={{
      p: 3,
      maxWidth: 640,
      width: '100%',
      ...(danger && { borderColor: 'error.main' }),
    }}
  >
    <Stack spacing={2}>
      <Typography
        variant="h6"
        component="h2"
        color={danger ? 'error' : undefined}
      >
        {title}
      </Typography>
      {description && (
        <Typography variant="body2" color="text.secondary">
          {description}
        </Typography>
      )}
      {children}
    </Stack>
  </Paper>
);
