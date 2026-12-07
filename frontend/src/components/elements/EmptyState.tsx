import { Box, Button, Stack, Typography } from '@mui/material';
import { ReactNode } from 'react';

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
}

interface EmptyStateProps {
  /** One short sentence: what this list or page is for. */
  text: string;
  /** The one or two next steps, as buttons; the first one is the main one. */
  actions?: EmptyStateAction[];
  /** Less space around it, for side panels and table cells. */
  dense?: boolean;
}

/**
 * What an empty list or page shows: what it is for and what to do next.
 * Buttons that create something are left out by the caller when the user
 * may only read.
 */
export const EmptyState = ({
  text,
  actions = [],
  dense = false,
}: EmptyStateProps) => (
  <Box
    data-testid="empty-state"
    sx={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: dense ? 1.5 : 2,
      py: dense ? 4 : 6,
      px: 2,
      textAlign: 'center',
    }}
  >
    <Typography
      color="text.secondary"
      variant={dense ? 'body2' : 'body1'}
      sx={{ maxWidth: 480 }}
    >
      {text}
    </Typography>
    {actions.length > 0 && (
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ flexWrap: 'wrap', justifyContent: 'center' }}
      >
        {actions.map((action, index) => (
          <Button
            key={action.label}
            variant={index === 0 ? 'contained' : 'outlined'}
            size={dense ? 'small' : 'medium'}
            startIcon={action.icon}
            onClick={() => action.onClick()}
          >
            {action.label}
          </Button>
        ))}
      </Stack>
    )}
  </Box>
);
