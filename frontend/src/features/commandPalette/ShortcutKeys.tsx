import { Box } from '@mui/material';
import { formatShortcut, shortcutKeys } from './shortcuts.ts';

/** A shortcut as keyboard keys: "Ctrl" "K". */
export function ShortcutKeys({ keys }: { keys: string[] }) {
  return (
    <Box
      component="span"
      aria-label={formatShortcut(keys)}
      sx={{ display: 'inline-flex', gap: 0.5, ml: 1, flexShrink: 0 }}
    >
      {shortcutKeys(keys).map((key) => (
        <Box
          key={key}
          component="kbd"
          aria-hidden
          sx={{
            fontFamily: 'inherit',
            fontSize: '0.75rem',
            lineHeight: 1.6,
            px: 0.75,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            color: 'text.secondary',
            bgcolor: 'background.paper',
          }}
        >
          {key}
        </Box>
      ))}
    </Box>
  );
}
