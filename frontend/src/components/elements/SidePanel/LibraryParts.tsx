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
import { ReactNode, UIEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

export type LibraryView = 'grid' | 'list';
export type LibrarySort = 'recent' | 'name';

/** How many items are shown at first, and added each time the list is scrolled to its end. */
export const LIBRARY_CHUNK = 18;

export interface LibraryAction {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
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
        sx={{ minWidth: 130, '& .MuiSelect-select': { py: 0.6 } }}
        aria-label={t('library.sort')}
      >
        <MenuItem value="recent">{t('library.sortRecent')}</MenuItem>
        <MenuItem value="name">{t('library.sortName')}</MenuItem>
      </Select>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={view}
        onChange={(_event, next: LibraryView | null) => next && onViewChange(next)}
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

/** A grid tile: square thumbnail with a type badge, title, actions. */
export const LibraryTile = ({
  thumbnail,
  title,
  badge,
  actions,
}: {
  thumbnail: string;
  title: string;
  badge?: ReactNode;
  actions: LibraryAction[];
}) => (
  <Box
    sx={{
      border: 1,
      borderColor: 'divider',
      borderRadius: 1,
      overflow: 'hidden',
      bgcolor: 'background.paper',
      '&:hover, &:focus-within': { borderColor: 'primary.main' },
    }}
  >
    <Box sx={{ position: 'relative', aspectRatio: '1 / 1', bgcolor: 'grey.200' }}>
      <Box
        component="img"
        src={thumbnail}
        alt=""
        loading="lazy"
        sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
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

/** A list row: small thumbnail, title, type, date, actions. */
export const LibraryRow = ({
  thumbnail,
  title,
  type,
  date,
  actions,
}: {
  thumbnail: string;
  title: string;
  type: string;
  date: string;
  actions: LibraryAction[];
}) => (
  <Stack
    direction="row"
    spacing={1}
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
      sx={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 0.5, flexShrink: 0 }}
    />
    <Box sx={{ minWidth: 0, flexGrow: 1 }}>
      <Typography variant="body2" noWrap title={title} sx={{ fontWeight: 500 }}>
        {title}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap component="p">
        {type} · {date}
      </Typography>
    </Box>
    <Box sx={{ flexShrink: 0, width: 128 }}>
      <LibraryActions actions={actions} />
    </Box>
  </Stack>
);

/** Scrollable area that shows more items when scrolled near its end. */
export const LibraryScroller = ({
  children,
  onEndReached,
}: {
  children: ReactNode;
  onEndReached: () => void;
}) => (
  <Box
    data-testid="library-scroller"
    onScroll={(event: UIEvent<HTMLDivElement>) => {
      const el = event.currentTarget;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) onEndReached();
    }}
    sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', px: 2, pb: 1 }}
  >
    {children}
  </Box>
);

export const LibraryGrid = ({ children }: { children: ReactNode }) => (
  <Box
    sx={{
      display: 'grid',
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
      gap: 1,
    }}
  >
    {children}
  </Box>
);

export const LibraryEmpty = ({ text }: { text: string }) => (
  <Typography color="text.secondary" sx={{ textAlign: 'center', py: 6 }}>
    {text}
  </Typography>
);
