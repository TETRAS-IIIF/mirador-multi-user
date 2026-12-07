import {
  ClipboardEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControl,
  InputBase,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import ViewAgendaIcon from '@mui/icons-material/ViewAgenda';
import SaveIcon from '@mui/icons-material/Save';
import UndoIcon from '@mui/icons-material/Undo';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import {
  ITEM_RIGHTS,
  OBJECT_ORIGIN,
  OBJECT_TYPES,
} from '../../../utils/mmu_types.ts';
import { useUnsavedChangesGuard } from '../../../utils/customHooks/useUnsavedChangesGuard.tsx';
import { getMetadataFormat } from '../api/getMetadataFormat.ts';
import { fetchMetadataForObject } from '../api/gettingMetadataForObject.ts';
import { saveMetadataForItem } from '../api/createMetadataForItem.ts';
import {
  isEditedElsewhere,
  MetadataFormat,
  MetadataValues,
  parsePastedCells,
  valueOf,
  withValue,
} from '../metadataValues.ts';

export interface MetadataTableItem {
  id: number;
  title: string;
  origin?: OBJECT_ORIGIN;
  rights?: ITEM_RIGHTS;
}

interface MetadataTableProps<T extends MetadataTableItem> {
  /** Rows: every item the list shows (filtered and sorted), paged here. */
  items: T[];
  objectType: OBJECT_TYPES;
  /** The user: their metadata formats are the columns. */
  userId: number;
  /** Back to the cards; asks first when rows are not saved. */
  onClose: () => void;
}

type SavedRow = { title: string; metadata: MetadataValues }[] | 'error';
type RowStatus = 'saving' | 'saved' | 'error';
type Cell = { row: number; col: number };
type Editing = Cell & { draft: string };

const MAX_LENGTH = 255;
const PAGE_SIZES = [10, 25, 50, 100];

/**
 * Metadata of several items in a table: rows are items, columns the terms
 * of a metadata format. Cells are edited in place with the keyboard; each
 * row is saved on its own, with the same API as the edit dialog.
 */
export const MetadataTable = <T extends MetadataTableItem>({
  items,
  objectType,
  userId,
  onClose,
}: MetadataTableProps<T>) => {
  const { t } = useTranslation();
  const [formats, setFormats] = useState<MetadataFormat[] | null>(null);
  const [formatTitle, setFormatTitle] = useState('');
  const [saved, setSaved] = useState<Record<number, SavedRow>>({});
  // Unsaved values, by item id then term.
  const [edits, setEdits] = useState<Record<number, MetadataValues>>({});
  const [status, setStatus] = useState<Record<number, RowStatus>>({});
  const [active, setActive] = useState<Cell>({ row: 0, col: 0 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const editingRef = useRef<Editing | null>(null);
  const cellRefs = useRef(new Map<string, HTMLElement>());
  const focusActive = useRef(false);
  const requested = useRef(new Set<number>());
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(PAGE_SIZES[1]);
  // A filter can shorten the list under the current page.
  const lastPage = Math.max(0, Math.ceil(items.length / rowsPerPage) - 1);
  const currentPage = Math.min(page, lastPage);
  // The rows shown; edits are kept by item id, whatever the page.
  const pageItems = useMemo(
    () =>
      items.slice(currentPage * rowsPerPage, (currentPage + 1) * rowsPerPage),
    [items, currentPage, rowsPerPage],
  );

  useEffect(() => {
    let cancelled = false;
    getMetadataFormat(userId).then((list: MetadataFormat[]) => {
      if (cancelled) return;
      const usable = Array.isArray(list) ? list : [];
      setFormats(usable);
      setFormatTitle((current) => current || usable[0]?.title || '');
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Saved metadata of each row, loaded once per item, when its page shows.
  useEffect(() => {
    for (const item of pageItems) {
      if (requested.current.has(item.id)) continue;
      requested.current.add(item.id);
      fetchMetadataForObject(item.id, objectType)
        .then((list: { title: string; metadata?: MetadataValues | null }[]) =>
          setSaved((prev) => ({
            ...prev,
            [item.id]: (Array.isArray(list) ? list : []).map((entry) => ({
              title: entry.title,
              metadata: entry.metadata ?? {},
            })),
          })),
        )
        .catch(() => setSaved((prev) => ({ ...prev, [item.id]: 'error' })));
    }
  }, [pageItems, objectType]);

  const format = formats?.find((f) => f.title === formatTitle);
  const columns = useMemo(
    () =>
      (format?.metadata ?? []).filter(
        (field) =>
          !items.length ||
          items.some((item) => !isEditedElsewhere(field.term, item)),
      ),
    [format, items],
  );

  const savedValues = useCallback(
    (id: number): MetadataValues => {
      const row = saved[id];
      if (!row || row === 'error') return {};
      return row.find((entry) => entry.title === formatTitle)?.metadata ?? {};
    },
    [saved, formatTitle],
  );

  const cellValue = (id: number, term: string) => {
    const edited = edits[id];
    return edited && term in edited
      ? edited[term]
      : valueOf(savedValues(id), term);
  };

  const isEditable = (row: number) => {
    const item = pageItems[row];
    if (!item) return false;
    const loaded = saved[item.id];
    return (
      loaded !== undefined &&
      loaded !== 'error' &&
      item.rights !== ITEM_RIGHTS.READER &&
      status[item.id] !== 'saving'
    );
  };

  /** Sets cells of one or more rows; a value equal to the saved one is not an edit. */
  const setCells = (changes: { id: number; term: string; value: string }[]) => {
    if (!changes.length) return;
    setEdits((prev) => {
      const next = { ...prev };
      for (const { id, term, value } of changes) {
        const row = { ...(next[id] ?? {}) };
        if (value === valueOf(savedValues(id), term)) delete row[term];
        else row[term] = value;
        if (Object.keys(row).length) next[id] = row;
        else delete next[id];
      }
      return next;
    });
    setStatus((prev) => {
      const next = { ...prev };
      for (const { id } of changes) if (next[id] === 'saved') delete next[id];
      return next;
    });
  };

  const dirtyIds = Object.keys(edits).map(Number);
  const { requestClose, confirmDialog } = useUnsavedChangesGuard(
    dirtyIds.length > 0,
  );

  const move = (row: number, col: number) => {
    if (
      row < 0 ||
      row >= pageItems.length ||
      col < 0 ||
      col >= columns.length
    ) {
      return false;
    }
    focusActive.current = true;
    setActive({ row, col });
    return true;
  };

  // Keyboard moves keep the focus on the active cell.
  useLayoutEffect(() => {
    if (!focusActive.current || editing) return;
    focusActive.current = false;
    cellRefs.current.get(`${active.row}:${active.col}`)?.focus();
  }, [active, editing]);

  const startEditing = (row: number, col: number, draft?: string) => {
    if (!isEditable(row) || !columns[col]) return;
    const value = draft ?? cellValue(pageItems[row].id, columns[col].term);
    const next = { row, col, draft: value.slice(0, MAX_LENGTH) };
    editingRef.current = next;
    setActive({ row, col });
    setEditing(next);
  };

  const commit = () => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    setEditing(null);
    const item = pageItems[current.row];
    const field = columns[current.col];
    if (item && field) {
      setCells([{ id: item.id, term: field.term, value: current.draft }]);
    }
  };

  const cancel = () => {
    editingRef.current = null;
    setEditing(null);
    focusActive.current = true;
  };

  const nextCell = ({ row, col }: Cell, back: boolean): Cell | null => {
    const index = row * columns.length + col + (back ? -1 : 1);
    if (index < 0 || index >= pageItems.length * columns.length) return null;
    return {
      row: Math.floor(index / columns.length),
      col: index % columns.length,
    };
  };

  const onCellKeyDown = (event: KeyboardEvent, row: number, col: number) => {
    if (editing) return;
    const { key, shiftKey, ctrlKey, metaKey, altKey } = event;
    let handled = true;
    switch (key) {
      case 'ArrowUp':
        move(row - 1, col);
        break;
      case 'ArrowDown':
        move(row + 1, col);
        break;
      case 'ArrowLeft':
        move(row, col - 1);
        break;
      case 'ArrowRight':
        move(row, col + 1);
        break;
      case 'Home':
        move(row, 0);
        break;
      case 'End':
        move(row, columns.length - 1);
        break;
      case 'Tab': {
        const next = nextCell({ row, col }, shiftKey);
        // Out of the table: the browser moves the focus on.
        handled = next !== null && move(next.row, next.col);
        break;
      }
      case 'Enter':
      case 'F2':
        startEditing(row, col);
        break;
      case 'Delete':
      case 'Backspace':
        if (isEditable(row)) {
          setCells([
            { id: pageItems[row].id, term: columns[col].term, value: '' },
          ]);
        }
        break;
      default:
        // Typing a character starts editing with it, as in a spreadsheet.
        if (key.length === 1 && !ctrlKey && !metaKey && !altKey) {
          startEditing(row, col, key);
        } else {
          handled = false;
        }
    }
    if (handled) event.preventDefault();
  };

  const onInputKeyDown = (event: KeyboardEvent) => {
    const current = editingRef.current;
    if (!current) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      // Not to close an enclosing dialog.
      event.stopPropagation();
      cancel();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      if (!move(current.row + 1, current.col)) focusActive.current = true;
    } else if (event.key === 'Tab') {
      event.preventDefault();
      commit();
      const next = nextCell(current, event.shiftKey);
      if (!next || !move(next.row, next.col)) focusActive.current = true;
    }
  };

  // A block copied from a spreadsheet fills the cells from the active one.
  const onPaste = (event: ClipboardEvent) => {
    if (editing) return;
    const text = event.clipboardData.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    const changes: { id: number; term: string; value: string }[] = [];
    parsePastedCells(text).forEach((cells, i) => {
      const row = active.row + i;
      if (row >= pageItems.length || !isEditable(row)) return;
      cells.forEach((value, j) => {
        const field = columns[active.col + j];
        if (field) {
          changes.push({
            id: pageItems[row].id,
            term: field.term,
            value: value.slice(0, MAX_LENGTH),
          });
        }
      });
    });
    setCells(changes);
  };

  const saveRow = async (item: T) => {
    const rowEdits = edits[item.id];
    if (!rowEdits || !format) return;
    let values = { ...savedValues(item.id) };
    for (const [term, value] of Object.entries(rowEdits)) {
      values = withValue(values, term, value);
    }
    setStatus((prev) => ({ ...prev, [item.id]: 'saving' }));
    try {
      await saveMetadataForItem(
        objectType,
        item.id,
        format.title,
        values,
        userId,
      );
    } catch {
      setStatus((prev) => ({ ...prev, [item.id]: 'error' }));
      toast.error(t('metadataTable.saveError', { title: item.title }));
      return;
    }
    setSaved((prev) => {
      const row = prev[item.id];
      const others =
        row && row !== 'error'
          ? row.filter((entry) => entry.title !== format.title)
          : [];
      return {
        ...prev,
        [item.id]: [...others, { title: format.title, metadata: values }],
      };
    });
    // Cells typed while saving stay unsaved.
    setEdits((prev) => {
      const row = { ...(prev[item.id] ?? {}) };
      for (const [term, value] of Object.entries(rowEdits)) {
        if (row[term] === value) delete row[term];
      }
      const next = { ...prev };
      if (Object.keys(row).length) next[item.id] = row;
      else delete next[item.id];
      return next;
    });
    setStatus((prev) => ({ ...prev, [item.id]: 'saved' }));
  };

  const discardRow = (id: number) => {
    setEdits((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setStatus((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const changeFormat = (title: string) =>
    requestClose(() => {
      cancel();
      setEdits({});
      setStatus({});
      setActive({ row: 0, col: 0 });
      setFormatTitle(title);
    });

  // Another page: the cell being edited is kept, the first cell is active.
  const changePage = (next: number, size = rowsPerPage) => {
    commit();
    setActive({ row: 0, col: 0 });
    setRowsPerPage(size);
    setPage(next);
  };

  const showsManifests = objectType === OBJECT_TYPES.MANIFEST;

  return (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid="metadata-table">
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1 }}
      >
        <Typography variant="h6" component="h2">
          {t('metadataTable.title')}
        </Typography>
        {formats && formats.length > 0 && (
          <FormControl size="small" sx={{ minWidth: 200 }}>
            <InputLabel id="metadata-table-format">
              {t('metadataTable.format')}
            </InputLabel>
            <Select
              labelId="metadata-table-format"
              label={t('metadataTable.format')}
              value={formatTitle}
              onChange={(event) => changeFormat(event.target.value)}
            >
              {formats.map((f) => (
                <MenuItem key={f.id} value={f.title}>
                  {f.title}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        {dirtyIds.length > 0 && (
          <Chip
            color="warning"
            variant="outlined"
            label={t('metadataTable.unsavedRows', { count: dirtyIds.length })}
          />
        )}
        <Box sx={{ flexGrow: 1 }} />
        <Button
          startIcon={<ViewAgendaIcon />}
          onClick={() => requestClose(onClose)}
        >
          {t('metadataTable.close')}
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {t('metadataTable.help')}
      </Typography>
      {showsManifests && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {t('metadataTable.hostedHint')}
        </Typography>
      )}
      {formats === null ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
          <CircularProgress size={24} />
        </Box>
      ) : !format ? (
        <Typography sx={{ p: 2 }}>{t('metadataTable.noFormat')}</Typography>
      ) : (
        <TableContainer sx={{ maxHeight: '65vh' }}>
          <Table
            stickyHeader
            size="small"
            role="grid"
            aria-label={t('metadataTable.title')}
            onPaste={onPaste}
          >
            <TableHead>
              <TableRow>
                <TableCell>{t('metadataTable.name')}</TableCell>
                {columns.map((field) => (
                  <TableCell key={field.term} sx={{ minWidth: 160 }}>
                    <Tooltip title={field.definition ?? ''}>
                      <span>{field.label || field.term}</span>
                    </Tooltip>
                  </TableCell>
                ))}
                <TableCell>{t('metadataTable.actions')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {pageItems.map((item, row) => {
                const loaded = saved[item.id];
                const rowStatus = status[item.id];
                const dirty = Boolean(edits[item.id]);
                const readOnly = item.rights === ITEM_RIGHTS.READER;
                return (
                  <TableRow
                    key={item.id}
                    data-testid={`metadata-row-${item.id}`}
                  >
                    <TableCell component="th" scope="row">
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: 'center' }}
                      >
                        <span>{item.title}</span>
                        {showsManifests &&
                          item.origin === OBJECT_ORIGIN.LINK && (
                            <Tooltip title={t('metadataTable.linkedTooltip')}>
                              <Chip
                                size="small"
                                label={t('metadataTable.linked')}
                              />
                            </Tooltip>
                          )}
                        {loaded === undefined && <CircularProgress size={14} />}
                      </Stack>
                      {loaded === 'error' && (
                        <Typography variant="caption" color="error">
                          {t('metadataTable.loadError')}
                        </Typography>
                      )}
                      {readOnly && (
                        <Typography variant="caption" color="text.secondary">
                          {t('metadataTable.readOnly')}
                        </Typography>
                      )}
                    </TableCell>
                    {columns.map((field, col) => {
                      const value = cellValue(item.id, field.term);
                      const unsaved = Boolean(
                        edits[item.id] && field.term in edits[item.id],
                      );
                      const isActive = active.row === row && active.col === col;
                      const isEditing =
                        editing?.row === row && editing?.col === col;
                      return (
                        <TableCell
                          key={field.term}
                          role="gridcell"
                          aria-label={`${item.title}, ${field.label || field.term}`}
                          aria-selected={isActive}
                          aria-readonly={!isEditable(row)}
                          data-unsaved={unsaved || undefined}
                          title={
                            unsaved ? t('metadataTable.unsavedCell') : undefined
                          }
                          tabIndex={isActive && !isEditing ? 0 : -1}
                          ref={(el: HTMLElement | null) => {
                            const key = `${row}:${col}`;
                            if (el) cellRefs.current.set(key, el);
                            else cellRefs.current.delete(key);
                          }}
                          onClick={() => setActive({ row, col })}
                          onDoubleClick={() => startEditing(row, col)}
                          onKeyDown={(event) => onCellKeyDown(event, row, col)}
                          sx={{
                            cursor: 'cell',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: 280,
                            outline: isActive ? '2px solid' : 'none',
                            outlineColor: 'primary.main',
                            outlineOffset: '-2px',
                            backgroundColor: unsaved
                              ? 'rgba(255, 193, 7, 0.18)'
                              : undefined,
                            borderLeft: unsaved ? '3px solid' : undefined,
                            borderLeftColor: unsaved
                              ? 'warning.main'
                              : undefined,
                          }}
                        >
                          {isEditing ? (
                            <InputBase
                              autoFocus
                              fullWidth
                              value={editing.draft}
                              inputProps={{
                                maxLength: MAX_LENGTH,
                                'aria-label': `${item.title}, ${field.label || field.term}`,
                              }}
                              onChange={(event) => {
                                const next = {
                                  ...editing,
                                  draft: event.target.value,
                                };
                                editingRef.current = next;
                                setEditing(next);
                              }}
                              onKeyDown={onInputKeyDown}
                              onBlur={commit}
                            />
                          ) : (
                            value
                          )}
                        </TableCell>
                      );
                    })}
                    <TableCell>
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: 'center' }}
                      >
                        {rowStatus === 'saved' && !dirty ? (
                          <Typography variant="body2" color="success.main">
                            {t('metadataTable.saved')}
                          </Typography>
                        ) : (
                          <Tooltip
                            describeChild
                            title={t('metadataTable.saveTooltip')}
                          >
                            <span>
                              <Button
                                size="small"
                                variant={dirty ? 'contained' : 'outlined'}
                                startIcon={
                                  rowStatus === 'saving' ? (
                                    <CircularProgress size={14} />
                                  ) : (
                                    <SaveIcon />
                                  )
                                }
                                disabled={!dirty || rowStatus === 'saving'}
                                onClick={() => saveRow(item)}
                                aria-label={`${
                                  rowStatus === 'error'
                                    ? t('metadataTable.retry')
                                    : t('metadataTable.save')
                                } ${item.title}`}
                              >
                                {rowStatus === 'saving'
                                  ? t('metadataTable.saving')
                                  : rowStatus === 'error'
                                    ? t('metadataTable.retry')
                                    : t('metadataTable.save')}
                              </Button>
                            </span>
                          </Tooltip>
                        )}
                        {dirty && rowStatus !== 'saving' && (
                          <Tooltip
                            describeChild
                            title={t('metadataTable.discardTooltip')}
                          >
                            <Button
                              size="small"
                              color="inherit"
                              startIcon={<UndoIcon />}
                              onClick={() => discardRow(item.id)}
                            >
                              {t('metadataTable.discard')}
                            </Button>
                          </Tooltip>
                        )}
                      </Stack>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {format && items.length > 0 && (
        <TablePagination
          component="div"
          count={items.length}
          page={currentPage}
          rowsPerPage={rowsPerPage}
          rowsPerPageOptions={PAGE_SIZES}
          onPageChange={(_, next) => changePage(next)}
          onRowsPerPageChange={(event) =>
            changePage(0, Number(event.target.value))
          }
          labelRowsPerPage={t('metadataTable.rowsPerPage')}
          labelDisplayedRows={({ from, to, count }) =>
            t('metadataTable.displayedRows', { from, to, count })
          }
        />
      )}
      {confirmDialog}
    </Paper>
  );
};
