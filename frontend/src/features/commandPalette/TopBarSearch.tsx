import { useEffect, useMemo, useState } from 'react';
import { ButtonBase, IconButton, Tooltip, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useTranslation } from 'react-i18next';
import { Project } from '../projects/types/types.ts';
import { Manifest } from '../manifest/types/types.ts';
import { Media } from '../media/types/types.ts';
import { User } from '../auth/types/types.ts';
import { isAssistantEnabled } from '../assistant/api.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { paletteActions } from './paletteActions.ts';
import { useShortcutHelpAvailable } from './helpBridge.ts';
import { isSearchShortcut, isTypingTarget, SHORTCUTS } from './shortcuts.ts';
import { ShortcutKeys } from './ShortcutKeys.tsx';

interface TopBarSearchProps {
  user: User;
  projects: Project[];
  manifests: Manifest[];
  medias: Media[];
  /** A project's workspace is open. */
  projectOpen: boolean;
  /** Its id. */
  projectId?: number;
  /** Shows an app URL. */
  goTo: (path: string) => void;
  /** Only the search icon, for the collapsed side menu. */
  compact?: boolean;
}

/**
 * The side menu's "search everything" field. A click, or Ctrl+K (⌘K) from
 * anywhere but another text field, opens the search dialog.
 */
export function TopBarSearch({
  user,
  projects,
  manifests,
  medias,
  projectOpen,
  projectId,
  goTo,
  compact = false,
}: TopBarSearchProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const helpAvailable = useShortcutHelpAvailable();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isSearchShortcut(event) || isTypingTarget(event.target)) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const actions = useMemo(
    () =>
      paletteActions({
        isAdmin: Boolean(user._isAdmin),
        assistantEnabled: isAssistantEnabled(),
        projectOpen,
        projectId,
        helpAvailable,
        goTo,
      }),
    [goTo, helpAvailable, projectOpen, projectId, user._isAdmin],
  );

  const placeholder = t('commandPalette.placeholder');
  const buttonProps = {
    onClick: () => setOpen(true),
    'aria-label': placeholder,
    'aria-haspopup': 'dialog' as const,
    'aria-keyshortcuts': 'Control+K Meta+K',
    'data-testid': 'top-bar-search',
    'data-assistant-target': 'search.open',
  };
  return (
    <>
      <Tooltip title={placeholder} placement="right">
        {compact ? (
          <IconButton {...buttonProps}>
            <SearchIcon />
          </IconButton>
        ) : (
          <ButtonBase
            {...buttonProps}
            sx={{
              width: '100%',
              minWidth: 0,
              justifyContent: 'flex-start',
              gap: 1,
              px: 1.5,
              py: 0.75,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              bgcolor: 'action.hover',
              color: 'text.secondary',
              '&:hover': { borderColor: 'text.secondary' },
            }}
          >
            <SearchIcon fontSize="small" />
            <Typography
              variant="body2"
              noWrap
              sx={{ flex: 1, textAlign: 'left', minWidth: 0 }}
            >
              {t('search')}
            </Typography>
            <ShortcutKeys keys={SHORTCUTS.search.keys} />
          </ButtonBase>
        )}
      </Tooltip>
      {open && (
        <CommandPalette
          open
          onClose={() => setOpen(false)}
          projects={projects}
          manifests={manifests}
          medias={medias}
          actions={actions}
          goTo={goTo}
        />
      )}
    </>
  );
}
