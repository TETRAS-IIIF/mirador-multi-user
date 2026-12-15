import {
  Autocomplete,
  Box,
  Chip,
  FormControl,
  IconButton,
  InputAdornment,
  InputLabel,
  Link,
  MenuItem,
  Select,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ListView } from '../../utils/customHooks/useListView.ts';
import {
  LIST_OWNER_FILTERS,
  LIST_SORT_FIELDS,
  LIST_UPDATED_FILTERS,
  ListOwnerFilter,
  ListSortField,
  ListUpdatedFilter,
  ListViewItem,
} from '../../utils/listView.ts';

export const SEARCH_DEBOUNCE_MS = 300;

interface ListToolbarProps<T extends ListViewItem> {
  view: ListView<T>;
  searchLabel: string;
  /** Word for the count line: "projects", "manifests", "media". */
  itemsLabel: string;
  /** Filters only this list has (media types…), after the common ones. */
  extraFilters?: ReactNode;
  /** Buttons on the right, before the sort menu (metadata table…). */
  actions?: ReactNode;
  /** Labels of the extra filters' active values, shown as chips. */
  extraChips?: { key: string; label: string; onDelete: () => void }[];
}

/**
 * Search, filters and sort of a list, and the line that says how many items
 * match. The list state lives in `useListView`.
 */
export function ListToolbar<T extends ListViewItem>({
  view,
  searchLabel,
  itemsLabel,
  extraFilters,
  actions,
  extraChips = [],
}: ListToolbarProps<T>) {
  const { t } = useTranslation();
  const { state } = view;

  // The field shows what is typed at once; the list follows after a pause.
  // One timer for the whole life of the toolbar: a pending search is
  // replaced by the next key, and dropped when the search is cleared.
  const [text, setText] = useState(state.q);
  const sent = useRef(state.q);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setQuery = useRef(view.setQuery);
  setQuery.current = view.setQuery;
  const cancelPending = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => cancelPending, []);
  useEffect(() => {
    // Cleared or changed from outside (chip, "clear all", back button).
    if (state.q !== sent.current) {
      cancelPending();
      sent.current = state.q;
      setText(state.q);
    }
  }, [state.q]);
  const onText = (value: string) => {
    setText(value);
    cancelPending();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      sent.current = value;
      setQuery.current(value);
    }, SEARCH_DEBOUNCE_MS);
  };
  const clearText = () => {
    cancelPending();
    setText('');
    sent.current = '';
    view.setQuery('');
  };

  const showTags = view.availableTags.length > 0 || state.tags.length > 0;
  const from = view.total === 0 ? 0 : (view.page - 1) * state.size + 1;
  const to = Math.min(view.page * state.size, view.total);

  const chips = [
    ...(state.q.trim()
      ? [{ key: 'q', label: `“${state.q.trim()}”`, onDelete: clearText }]
      : []),
    ...(state.owner !== 'all'
      ? [
          {
            key: 'owner',
            label: t(`list.owner.${state.owner}`),
            onDelete: () => view.setOwner('all'),
          },
        ]
      : []),
    ...state.tags.map((tag) => ({
      key: `tag:${tag}`,
      label: tag,
      onDelete: () => view.setTags(state.tags.filter((t2) => t2 !== tag)),
    })),
    ...(state.updated !== 'any'
      ? [
          {
            key: 'updated',
            label: t(`list.updated.${state.updated}`),
            onDelete: () => view.setUpdated('any'),
          },
        ]
      : []),
    ...extraChips,
  ];

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        width: '100%',
        // Room for the field labels when the toolbar sticks to the top.
        paddingTop: 1,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 1.5,
        }}
      >
        <TextField
          size="small"
          label={searchLabel}
          value={text}
          onChange={(event) => onText(event.target.value)}
          sx={{ width: 280 }}
          slotProps={{
            htmlInput: { maxLength: 255 },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: text ? (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    aria-label={t('list.clearSearch')}
                    onClick={clearText}
                  >
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : undefined,
            },
          }}
        />
        <ToggleButtonGroup
          size="small"
          exclusive
          color="primary"
          value={state.owner}
          aria-label={t('list.owner.label')}
          onChange={(_event, value: ListOwnerFilter | null) =>
            value && view.setOwner(value)
          }
        >
          {LIST_OWNER_FILTERS.map((owner) => (
            <ToggleButton
              key={owner}
              value={owner}
              sx={{ textTransform: 'none' }}
            >
              {t(`list.owner.${owner}`)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {showTags && (
          <Autocomplete
            multiple
            size="small"
            options={view.availableTags}
            value={state.tags}
            onChange={(_event, value) => view.setTags(value)}
            renderValue={() => null}
            disableCloseOnSelect
            sx={{ width: 200 }}
            renderInput={(params) => (
              <TextField
                {...params}
                label={t('list.tags')}
                placeholder={
                  state.tags.length
                    ? t('list.tagsSelected', { count: state.tags.length })
                    : undefined
                }
              />
            )}
            noOptionsText={t('noOptions')}
          />
        )}
        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel id="list-updated-label">
            {t('list.updated.label')}
          </InputLabel>
          <Select
            labelId="list-updated-label"
            label={t('list.updated.label')}
            value={state.updated}
            onChange={(event) =>
              view.setUpdated(event.target.value as ListUpdatedFilter)
            }
          >
            {LIST_UPDATED_FILTERS.map((updated) => (
              <MenuItem key={updated} value={updated}>
                {t(`list.updated.${updated}`)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        {extraFilters}
        <Box sx={{ flexGrow: 1 }} />
        {actions}
        <FormControl size="small" sx={{ minWidth: 160 }}>
          <InputLabel id="list-sort-label">{t('sort_by')}</InputLabel>
          <Select
            labelId="list-sort-label"
            label={t('sort_by')}
            value={state.sort}
            onChange={(event) =>
              view.setSort(event.target.value as ListSortField)
            }
          >
            {LIST_SORT_FIELDS.map((field) => (
              <MenuItem key={field} value={field}>
                {t(`list.sort.${field}`)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Tooltip title={t(state.dir === 'asc' ? 'sortAsc' : 'sortDesc')}>
          <IconButton
            onClick={view.toggleDir}
            aria-label={t(state.dir === 'asc' ? 'sortAsc' : 'sortDesc')}
          >
            {state.dir === 'asc' ? <ArrowUpwardIcon /> : <ArrowDownwardIcon />}
          </IconButton>
        </Tooltip>
      </Box>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 1,
          minHeight: 32,
        }}
      >
        {chips.length > 0 && (
          <>
            <Typography variant="body2" color="text.secondary">
              {t('list.activeFilters')}
            </Typography>
            {chips.map((chip) => (
              <Chip
                key={chip.key}
                size="small"
                color="primary"
                variant="outlined"
                label={chip.label}
                onDelete={chip.onDelete}
              />
            ))}
            <Link
              component="button"
              variant="body2"
              onClick={() => {
                clearText();
                view.clearFilters();
              }}
            >
              {t('list.clearAll')}
            </Link>
          </>
        )}
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ marginLeft: 'auto' }}
          data-testid="list-count"
        >
          {t('list.range', { from, to, total: view.total, items: itemsLabel })}
        </Typography>
      </Box>
    </Box>
  );
}
