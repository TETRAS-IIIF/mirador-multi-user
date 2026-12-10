import { useEffect, useState } from 'react';
import {
  Box,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Button,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { registerShortcutHelp } from './helpBridge.ts';
import {
  isHelpShortcut,
  isTypingTarget,
  SHORTCUT_CONTEXTS,
  shortcutsOf,
} from './shortcuts.ts';
import { ShortcutKeys } from './ShortcutKeys.tsx';

/** The "Keyboard shortcuts" sheet: every shortcut, by where it works. */
export function ShortcutSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="shortcut-help-title"
      data-testid="shortcut-help"
    >
      <DialogTitle id="shortcut-help-title">
        {t('shortcutHelp.title')}
      </DialogTitle>
      <DialogContent dividers>
        {SHORTCUT_CONTEXTS.map((context) => (
          <Box
            key={context}
            component="section"
            aria-labelledby={`shortcut-help-${context}`}
            sx={{ mb: 2, '&:last-of-type': { mb: 0 } }}
          >
            <Typography
              id={`shortcut-help-${context}`}
              variant="subtitle2"
              component="h3"
              sx={{ mb: 0.5 }}
            >
              {t(`shortcutHelp.contexts.${context}`)}
            </Typography>
            <Box
              component="dl"
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr auto',
                columnGap: 2,
                rowGap: 0.5,
                m: 0,
              }}
            >
              {shortcutsOf(context).map((shortcut) => (
                <Box key={shortcut.id} sx={{ display: 'contents' }}>
                  <Typography component="dt" variant="body2">
                    {t(shortcut.labelKey)}
                  </Typography>
                  <Box
                    component="dd"
                    sx={{
                      m: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-end',
                    }}
                  >
                    <ShortcutKeys keys={shortcut.keys} />
                    {shortcut.altKeys && (
                      <>
                        <Typography
                          component="span"
                          variant="caption"
                          color="text.secondary"
                          sx={{ ml: 1 }}
                        >
                          {t('shortcutHelp.or')}
                        </Typography>
                        <ShortcutKeys keys={shortcut.altKeys} />
                      </>
                    )}
                  </Box>
                </Box>
              ))}
            </Box>
          </Box>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('shortcutHelp.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Mounted once in the app shell: "?" opens the shortcut sheet from anywhere
 * but a text field, and the search box and the menu open it too.
 */
export function ShortcutHelp() {
  const [open, setOpen] = useState(false);

  useEffect(() => registerShortcutHelp(() => setOpen(true)), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !isHelpShortcut(event) ||
        isTypingTarget(event.target)
      ) {
        return;
      }
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return <ShortcutSheet open={open} onClose={() => setOpen(false)} />;
}
