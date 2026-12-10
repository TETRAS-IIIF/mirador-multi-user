import {
  KeyboardEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Box,
  CircularProgress,
  Dialog,
  InputBase,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import WorkIcon from '@mui/icons-material/Work';
import ArticleIcon from '@mui/icons-material/Article';
import PermMediaIcon from '@mui/icons-material/PermMedia';
import CommentIcon from '@mui/icons-material/Comment';
import BoltIcon from '@mui/icons-material/Bolt';
import { useTranslation } from 'react-i18next';
import { Project } from '../projects/types/types.ts';
import { Manifest } from '../manifest/types/types.ts';
import { Media } from '../media/types/types.ts';
import { matchesSearch } from '../library/libraryUtils.ts';
import { textOf } from '../annotations/annotationDiff.ts';
import { getAnnotationCanvasId } from '../annotations/annotationUtils.ts';
import { MENU_ELEMENT } from '../../utils/utils.ts';
import {
  manifestPath,
  pathOfMenu,
  projectPath,
} from '../../routes/appPaths.ts';
import { PaletteAction } from './paletteActions.ts';
import { isSearchShortcut } from './shortcuts.ts';
import { ShortcutKeys } from './ShortcutKeys.tsx';
import { useAnnotationQuickSearch } from './useAnnotationQuickSearch.ts';
import { SearchEmptyState } from '../../components/elements/ListEmptyStates.tsx';

/** Results shown per group (projects, manifests, media). */
export const RESULTS_PER_GROUP = 5;

type Group = 'projects' | 'manifests' | 'media' | 'annotations' | 'actions';

interface Item {
  key: string;
  group: Group;
  label: string;
  secondary?: string;
  shortcut?: string[];
  run: () => void;
}

const GROUP_ICONS: Record<Group, ReactNode> = {
  projects: <WorkIcon fontSize="small" />,
  manifests: <ArticleIcon fontSize="small" />,
  media: <PermMediaIcon fontSize="small" />,
  annotations: <CommentIcon fontSize="small" />,
  actions: <BoltIcon fontSize="small" />,
};

const firstMatches = <T extends { title: string }>(items: T[], text: string) =>
  text.trim()
    ? items
        .filter((item) => matchesSearch(item.title, text))
        .slice(0, RESULTS_PER_GROUP)
    : [];

const shorten = (text: string, max = 90) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  manifests: Manifest[];
  medias: Media[];
  actions: PaletteAction[];
  /** Shows an app URL. */
  goTo: (path: string) => void;
}

/**
 * The "search everything" dialog: projects, manifests and media the app has
 * loaded, annotations from the server's search, and actions. Arrows move,
 * Enter opens, Escape closes; everything also works with the mouse.
 */
export function CommandPalette({
  open,
  onClose,
  projects,
  manifests,
  medias,
  actions,
  goTo,
}: CommandPaletteProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement | null>(null);
  const annotations = useAnnotationQuickSearch(text);

  const projectTitles = useMemo(
    () => new Map(projects.map((p) => [p.id, p.title])),
    [projects],
  );

  const items = useMemo<Item[]>(() => {
    const words = text.trim();
    const actionItems = actions
      .map((action) => ({
        action,
        label: t(action.labelKey),
        keywords: action.keywordsKey ? t(action.keywordsKey) : '',
      }))
      .filter(
        ({ label, keywords }) =>
          !words || matchesSearch(`${label} ${keywords}`, words),
      )
      .map(({ action, label }): Item => ({
        key: `action-${action.id}`,
        group: 'actions',
        label,
        shortcut: action.shortcut,
        run: action.run,
      }));
    return [
      ...firstMatches(projects, words).map((project): Item => ({
        key: `project-${project.id}`,
        group: 'projects',
        label: project.title,
        run: () => goTo(projectPath(project.id)),
      })),
      ...firstMatches(manifests, words).map((manifest): Item => ({
        key: `manifest-${manifest.id}`,
        group: 'manifests',
        label: manifest.title,
        run: () => goTo(manifestPath(manifest.id)),
      })),
      ...firstMatches(medias, words).map((media): Item => ({
        key: `media-${media.id}`,
        group: 'media',
        label: media.title,
        run: () => goTo(pathOfMenu(MENU_ELEMENT.MEDIA)),
      })),
      ...annotations.rows.map((row): Item => {
        const canvas = getAnnotationCanvasId(
          row.content as { target?: unknown },
        );
        return {
          key: `annotation-${row.rowId}`,
          group: 'annotations',
          label: shorten(textOf(row.content) || t('commandPalette.noText')),
          secondary: projectTitles.get(row.projectId),
          run: () =>
            goTo(
              canvas
                ? `${projectPath(row.projectId)}?canvas=${encodeURIComponent(canvas)}`
                : projectPath(row.projectId),
            ),
        };
      }),
      ...actionItems,
    ];
  }, [
    actions,
    annotations.rows,
    goTo,
    manifests,
    medias,
    projectTitles,
    projects,
    t,
    text,
  ]);

  // New results: the first one is the one Enter opens.
  useEffect(() => setActive(0), [items.length, text]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (index + step + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(items[active]);
    } else if (isSearchShortcut(event.nativeEvent)) {
      event.preventDefault();
      onClose();
    }
  };

  const groups: Group[] = [
    'projects',
    'manifests',
    'media',
    'annotations',
    'actions',
  ];
  const optionId = (index: number) => `command-palette-option-${index}`;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-label={t('commandPalette.title')}
      slotProps={{
        paper: { sx: { alignSelf: 'flex-start', mt: '10vh' } },
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 2,
          py: 1,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <SearchIcon color="action" />
        <InputBase
          autoFocus
          fullWidth
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('commandPalette.placeholder')}
          inputProps={{
            'aria-label': t('commandPalette.placeholder'),
            role: 'combobox',
            'aria-expanded': true,
            'aria-controls': 'command-palette-results',
            'aria-activedescendant': items[active]
              ? optionId(active)
              : undefined,
          }}
        />
        {annotations.searching && (
          <CircularProgress
            size={18}
            aria-label={t('commandPalette.searchingAnnotations')}
          />
        )}
      </Box>
      <List
        ref={listRef}
        id="command-palette-results"
        role="listbox"
        aria-label={t('commandPalette.results')}
        dense
        sx={{ maxHeight: '60vh', overflowY: 'auto', py: 0 }}
      >
        {groups.map((group) => {
          const inGroup = items
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => item.group === group);
          if (inGroup.length === 0) return null;
          return (
            <li key={group} role="presentation">
              <ul
                role="group"
                aria-label={t(`commandPalette.groups.${group}`)}
                style={{ padding: 0 }}
              >
                <ListSubheader role="presentation" sx={{ lineHeight: '32px' }}>
                  {t(`commandPalette.groups.${group}`)}
                </ListSubheader>
                {inGroup.map(({ item, index }) => (
                  <ListItemButton
                    key={item.key}
                    id={optionId(index)}
                    data-index={index}
                    role="option"
                    aria-selected={index === active}
                    selected={index === active}
                    onMouseMove={() => setActive(index)}
                    onClick={() => choose(item)}
                  >
                    <ListItemIcon sx={{ minWidth: 36 }}>
                      {GROUP_ICONS[group]}
                    </ListItemIcon>
                    <ListItemText
                      primary={item.label}
                      secondary={item.secondary}
                      slotProps={{ primary: { noWrap: true } }}
                    />
                    {item.shortcut && <ShortcutKeys keys={item.shortcut} />}
                  </ListItemButton>
                ))}
              </ul>
            </li>
          );
        })}
      </List>
      {items.length === 0 && !annotations.searching && (
        <SearchEmptyState onClear={() => setText('')} />
      )}
      {annotations.failed && (
        <Typography color="error" variant="body2" sx={{ px: 2, pb: 1 }}>
          {t('commandPalette.annotationsFailed')}
        </Typography>
      )}
    </Dialog>
  );
}
