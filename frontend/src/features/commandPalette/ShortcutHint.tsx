import { Alert, Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { HintId, useHint } from './shortcutHints.ts';
import { openShortcutHelp } from './helpBridge.ts';
import { formatShortcut, SHORTCUTS } from './shortcuts.ts';

interface ShortcutHintProps {
  userId: number;
  /** A project's workspace is open. */
  workspaceOpen: boolean;
  /** The Annotations page is shown. */
  annotationsPage: boolean;
  /** On it, the review queue (`/app/annotations?tab=review`). */
  reviewQueue?: boolean;
}

/**
 * A small tip, the first time a user opens the workspace, the Annotations
 * page or its review queue, about the keys that work there. Once dismissed,
 * it no longer shows for that user in this browser.
 *
 * It floats over the bottom of the page column instead of taking a row, so
 * the workspace keeps the whole height.
 */
export function ShortcutHint({
  userId,
  workspaceOpen,
  annotationsPage,
  reviewQueue = false,
}: ShortcutHintProps) {
  const { t } = useTranslation();
  const review = useHint(
    userId,
    annotationsPage && reviewQueue ? 'review' : null,
  );
  const annotations = useHint(userId, annotationsPage ? 'annotations' : null);
  const workspace = useHint(userId, workspaceOpen ? 'workspace' : null);

  // In the review queue, its own tip first; the page's one after.
  const [hint, state]: [HintId, ReturnType<typeof useHint>] | [null, null] =
    review.visible
      ? ['review', review]
      : annotations.visible
        ? ['annotations', annotations]
        : workspace.visible
          ? ['workspace', workspace]
          : [null, null];
  if (!hint) return null;

  return (
    <Alert
      severity="info"
      variant="outlined"
      data-testid={`shortcut-hint-${hint}`}
      action={
        <>
          <Button
            color="inherit"
            size="small"
            onClick={() => openShortcutHelp()}
          >
            {t('shortcutHint.showAll')}
          </Button>
          <Button color="inherit" size="small" onClick={state.dismiss}>
            {t('shortcutHint.dismiss')}
          </Button>
        </>
      }
      sx={{
        position: 'absolute',
        bottom: 16,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'max-content',
        maxWidth: 'calc(100% - 32px)',
        py: 0,
        bgcolor: 'background.paper',
        boxShadow: 3,
        // Above Mirador's panels; the page column's transform keeps it under
        // dialogs, which open on the body.
        zIndex: (theme) => theme.zIndex.snackbar,
      }}
    >
      {t(`shortcutHint.${hint}`, {
        search: formatShortcut(SHORTCUTS.search.keys),
      })}
    </Alert>
  );
}
