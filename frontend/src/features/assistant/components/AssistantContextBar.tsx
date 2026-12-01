import { Stack, Typography } from '@mui/material';
import PlaceIcon from '@mui/icons-material/Place';

/** Under the dock's header: what the assistant can see right now. */
export function AssistantContextBar({ text }: { text: string }) {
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
      <Typography variant="caption" noWrap title={text}>
        {text}
      </Typography>
    </Stack>
  );
}
