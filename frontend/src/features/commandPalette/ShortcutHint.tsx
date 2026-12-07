import { Alert, Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { HintId, useHint, useReviewTabSelected } from './shortcutHints.ts';
import { openShortcutHelp } from './helpBridge.ts';
import { formatShortcut, SHORTCUTS } from './shortcuts.ts';

interface ShortcutHintProps {
  userId: number;
  /** A project's workspace is open. */
  workspaceOpen: boolean;
  /** The Annotations page is shown. */
  annotationsPage: boolean;
}

/**
 * A small tip, the first time a user opens the workspace, the Annotations
 * page or its review queue, about the keys that work there. Once dismissed,
 * it no longer shows for that user in this browser.
 */
export function ShortcutHint({
  userId,
  workspaceOpen,
  annotationsPage,
}: ShortcutHintProps) {
  const { t } = useTranslation();
  const reviewing = useReviewTabSelected(annotationsPage);
  const review = useHint(
    userId,
    annotationsPage && reviewing ? 'review' : null,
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
      sx={{ mx: 2, mt: 1, py: 0, flexShrink: 0 }}
    >
      {t(`shortcutHint.${hint}`, {
        search: formatShortcut(SHORTCUTS.search.keys),
      })}
    </Alert>
  );
}
