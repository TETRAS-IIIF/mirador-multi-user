import type { ReactNode } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import PlaceIcon from '@mui/icons-material/Place';

/** Under the dock's header: what the assistant can see right now. */
export function AssistantContextBar({
  text,
  action,
}: {
  text: string;
  /** A control at the right end (e.g. ask about a region). */
  action?: ReactNode;
}) {
  return (
    <Stack
      direction="row"
      spacing={0.75}
      data-testid="assistant-context"
      sx={{
        alignItems: 'center',
        px: 1.5,
        py: 0.75,
        bgcolor: 'action.hover',
        borderBottom: 1,
        borderColor: 'divider',
        color: 'primary.dark',
      }}
    >
      <PlaceIcon sx={{ fontSize: 16 }} />
      <Typography variant="caption" noWrap title={text} sx={{ flex: 1 }}>
        {text}
      </Typography>
      {action && <Box sx={{ flex: 'none', my: -0.5 }}>{action}</Box>}
    </Stack>
  );
}
