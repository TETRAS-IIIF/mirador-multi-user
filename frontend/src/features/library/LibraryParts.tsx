import {
  Box,
  Button,
  Chip,
  IconButton,
  InputAdornment,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Select,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import GridViewIcon from '@mui/icons-material/GridView';
import ViewListIcon from '@mui/icons-material/ViewList';
import {
  DragEvent,
  MouseEvent,
  ReactNode,
  UIEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { LibrarySort, LibraryView } from './libraryUtils.ts';

/** How many items are shown at first, and added each time the list is scrolled to its end. */
export const LIBRARY_CHUNK = 30;

export interface LibraryAction {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: (event: MouseEvent<HTMLElement>) => void;
}

export interface LibraryAddOption {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}

/** Search field, full width. */
export const LibrarySearch = ({
  placeholder,
  value,
  onChange,
}: {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) => (
  <TextField
    size="small"
    fullWidth
    placeholder={placeholder}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    slotProps={{
      htmlInput: { 'aria-label': placeholder },
      input: {
        startAdornment: (
          <InputAdornment position="start">
            <SearchIcon fontSize="small" />
          </InputAdornment>
        ),
      },
    }}
  />
);

/** Type filter as chips with counts. */
export const LibraryFilterChips = <T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; count: number }[];
  value: T;
  onChange: (value: T) => void;
}) => (
  <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
    {options.map((option) => (
      <Chip
        key={option.value}
        size="small"
        label={`${option.label} ${option.count}`}
        color={option.value === value ? 'primary' : 'default'}
        variant={option.value === value ? 'filled' : 'outlined'}
        aria-pressed={option.value === value}
        onClick={() => onChange(option.value)}
      />
    ))}
  </Stack>
);

/** Sort menu, grid/list toggle and the "+ Add" menu, on one line. */
export const LibraryToolbar = ({
  sort,
  onSortChange,
  view,
  onViewChange,
  addOptions,
}: {
  sort: LibrarySort;
  onSortChange: (sort: LibrarySort) => void;
  view: LibraryView;
  onViewChange: (view: LibraryView) => void;
  addOptions: LibraryAddOption[];
}) => {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      <Select
        size="small"
        value={sort}
        onChange={(event) => onSortChange(event.target.value as LibrarySort)}
        sx={{ minWidth: 120, '& .MuiSelect-select': { py: 0.6 } }}
        inputProps={{ 'aria-label': t('library.sort') }}
      >
        <MenuItem value="recent">{t('library.sortRecent')}</MenuItem>
        <MenuItem value="name">{t('library.sortName')}</MenuItem>
      </Select>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={view}
        onChange={(_event, next: LibraryView | null) =>
          next && onViewChange(next)
        }
      >
        <ToggleButton value="grid" aria-label={t('library.gridView')}>
          <GridViewIcon fontSize="small" />
        </ToggleButton>
        <ToggleButton value="list" aria-label={t('library.listView')}>
          <ViewListIcon fontSize="small" />
        </ToggleButton>
      </ToggleButtonGroup>
      <Box sx={{ flexGrow: 1 }} />
      <Button
        variant="contained"
        size="small"
        startIcon={<AddIcon />}
        aria-haspopup="menu"
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        {t('library.add')}
      </Button>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {addOptions.map((option) => (
          <MenuItem
            key={option.key}
            disabled={option.disabled}
            onClick={() => {
              setAnchor(null);
              option.onClick();
            }}
          >
            <ListItemIcon>{option.icon}</ListItemIcon>
            <ListItemText>{option.label}</ListItemText>
          </MenuItem>
        ))}
      </Menu>
    </Stack>
  );
};

/** Always-visible action buttons of a tile or row (keyboard reachable). */
export const LibraryActions = ({ actions }: { actions: LibraryAction[] }) => (
  <Stack direction="row" spacing={0} sx={{ justifyContent: 'space-between' }}>
    {actions.map((action) => (
      <Tooltip key={action.key} title={action.label}>
        <IconButton
          size="small"
          aria-label={action.label}
          onClick={action.onClick}
          sx={{ p: 0.5 }}
        >
          {action.icon}
        </IconButton>
      </Tooltip>
    ))}
  </Stack>
);

/**
 * A tile or row can be dragged: its link goes along, to drop in the
 * annotation editor's fields (or anywhere a URL is accepted).
 */
const dragProps = (link?: string, dragData?: Record<string, string>) =>
  link
    ? {
        draggable: true,
        onDragStart: (event: DragEvent) => {
          event.dataTransfer?.setData('text/uri-list', link);
          event.dataTransfer?.setData('text/plain', link);
          for (const [type, value] of Object.entries(dragData ?? {}))
            event.dataTransfer?.setData(type, value);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
        },
      }
    : {};

/** How long a click waits for a second one, before it counts as single. */
export const DOUBLE_CLICK_DELAY = 250;

/**
 * Mouse shortcuts of a thumbnail: click copies the link, double-click
 * previews. The same actions are buttons next to it, for the keyboard.
 * The click waits for a possible second one, so that a double-click leaves
 * the clipboard alone.
 */
const useThumbnailClicks = (
  onCopy: () => void,
  onPreview: (event: MouseEvent<HTMLElement>) => void,
) => {
  const { t } = useTranslation();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    'data-testid': 'library-thumbnail',
    title: t('library.thumbnailHint'),
    onClick: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(onCopy, DOUBLE_CLICK_DELAY);
    },
    onDoubleClick: (event: MouseEvent<HTMLElement>) => {
      clearTimeout(timer.current);
      onPreview(event);
    },
  };
};

/** A grid tile: square thumbnail with a type badge, title, actions. */
export const LibraryTile = ({
  thumbnail,
  title,
  badge,
  actions,
  link,
  dragData,
  onCopy,
  onPreview,
}: {
  thumbnail: string;
  title: string;
  badge?: ReactNode;
  actions: LibraryAction[];
  link?: string;
  /** More drag data (type → value), sent with the link. */
  dragData?: Record<string, string>;
  onCopy: () => void;
  onPreview: (event: MouseEvent<HTMLElement>) => void;
}) => {
  const thumbnailClicks = useThumbnailClicks(onCopy, onPreview);
  return (
    <Box
      data-testid="library-item"
      {...dragProps(link, dragData)}
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
        bgcolor: 'background.paper',
        '&:hover, &:focus-within': { borderColor: 'primary.main' },
      }}
    >
      <Box
        {...thumbnailClicks}
        sx={{
          position: 'relative',
          aspectRatio: '1 / 1',
          bgcolor: 'grey.200',
          cursor: 'pointer',
        }}
      >
        <Box
          component="img"
          src={thumbnail}
          alt=""
          loading="lazy"
          draggable={false}
          sx={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
        {badge && (
          <Box
            sx={{
              position: 'absolute',
              top: 4,
              left: 4,
              display: 'flex',
              p: '2px',
              borderRadius: 0.5,
              color: 'white',
              bgcolor: 'rgba(0,0,0,0.55)',
              '& svg': { fontSize: 16 },
            }}
          >
            {badge}
          </Box>
        )}
      </Box>
      <Typography
        variant="caption"
        component="p"
        noWrap
        title={title}
        sx={{ px: 0.75, pt: 0.5, fontWeight: 500 }}
      >
        {title}
      </Typography>
      <Box sx={{ px: 0.25 }}>
        <LibraryActions actions={actions} />
      </Box>
    </Box>
  );
};

/** A list row: small thumbnail, title, type, date, actions. */
export const LibraryRow = ({
  thumbnail,
  title,
  type,
  date,
  actions,
  link,
  dragData,
  onCopy,
  onPreview,
}: {
  thumbnail: string;
  title: string;
  type: string;
  date: string;
  actions: LibraryAction[];
  link?: string;
  /** More drag data (type → value), sent with the link. */
  dragData?: Record<string, string>;
  onCopy: () => void;
  onPreview: (event: MouseEvent<HTMLElement>) => void;
}) => {
  const thumbnailClicks = useThumbnailClicks(onCopy, onPreview);
  return (
    <Stack
      data-testid="library-item"
      direction="row"
      spacing={1}
      {...dragProps(link, dragData)}
      sx={{
        alignItems: 'center',
        py: 0.5,
        px: 0.5,
        borderBottom: 1,
        borderColor: 'divider',
        '&:hover, &:focus-within': { bgcolor: 'action.hover' },
      }}
    >
      <Box
        component="img"
        src={thumbnail}
        alt=""
        loading="lazy"
        draggable={false}
        {...thumbnailClicks}
        sx={{
          cursor: 'pointer',
          width: 40,
          height: 40,
          objectFit: 'cover',
          borderRadius: 0.5,
          flexShrink: 0,
        }}
      />
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
        <Typography
          variant="body2"
          noWrap
          title={title}
          sx={{ fontWeight: 500 }}
        >
          {title}
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          component="p"
        >
          {date ? `${type} · ${date}` : type}
        </Typography>
      </Box>
      <Box sx={{ flexShrink: 0 }}>
        <LibraryActions actions={actions} />
      </Box>
    </Stack>
  );
};

/**
 * Scrollable area that shows more items when scrolled near its end, with a
 * "Show more" button for keyboards and lists too short to scroll.
 */
export const LibraryScroller = ({
  children,
  hasMore,
  onEndReached,
}: {
  children: ReactNode;
  hasMore: boolean;
  onEndReached: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Box
      data-testid="library-scroller"
      onScroll={(event: UIEvent<HTMLDivElement>) => {
        const el = event.currentTarget;
        if (hasMore && el.scrollTop + el.clientHeight >= el.scrollHeight - 120)
          onEndReached();
      }}
      sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', px: 1.5, pb: 1 }}
    >
      {children}
      {hasMore && (
        <Box sx={{ textAlign: 'center', pt: 1 }}>
          <Button size="small" onClick={onEndReached}>
            {t('library.showMore')}
          </Button>
        </Box>
      )}
    </Box>
  );
};

export const LibraryGrid = ({ children }: { children: ReactNode }) => (
  <Box
    sx={{
      display: 'grid',
      // Three columns in the default width, more when the bar is wider.
      gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
      gap: 1,
    }}
  >
    {children}
  </Box>
);
