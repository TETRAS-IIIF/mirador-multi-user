import {
  Checkbox,
  CircularProgress,
  LinearProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
} from '@mui/material';
import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { getAnnotationCanvasId, getAnnotationId } from '../annotationUtils.ts';
import { canvasKey, useCanvasNames } from '../hooks/useCanvasNames.ts';
import { AnnotationTableRow } from './AnnotationTableRow';
import { Annotation } from '../types.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import { Project } from '../../projects/types/types.ts';
import { AnnotationSortKey } from '../../mirador/api/annotationApi.ts';
import { AnnotationSort } from '../hooks/useAnnotationSearch.ts';
import { PAGE_SIZES } from '../annotationSearchUrl.ts';

interface ColumnDef {
  id: string;
  labelKey: string;
  sx?: object;
  /** Server sort key; columns without one are not sortable. */
  sortKey?: AnnotationSortKey;
}

// The content takes the room; the other columns stay narrow and truncate
// their text (full text in a tooltip and in the details panel).
const COLUMNS: ColumnDef[] = [
  { id: 'content', labelKey: 'annotations.content', sx: { width: '60%' } },
  {
    id: 'where',
    labelKey: 'annotations.where',
    sortKey: 'project',
    sx: { width: 180 },
  },
  {
    id: 'creator',
    labelKey: 'annotations.creator',
    sortKey: 'creator',
    sx: { width: 110 },
  },
  {
    id: 'date',
    labelKey: 'annotations.date',
    sortKey: 'date',
    sx: { width: 90 },
  },
  {
    id: 'origin',
    labelKey: 'annotations.origin',
    sortKey: 'status',
    sx: { width: 100 },
  },
];

/** Checkbox + columns + actions. */
const COLUMN_COUNT = COLUMNS.length + 2;

/**
 * Pages longer than this render only the rows in view (plus a margin):
 * 200 rows with tooltips, previews and tags are slow to
 * mount and to update on each selection.
 */
export const VIRTUALIZE_ABOVE = 50;
/** First guess of a row's height; each row is then measured. */
const ESTIMATED_ROW_HEIGHT = 64;
/** Rows rendered above and below the visible ones. */
const OVERSCAN = 8;

interface AnnotationTableProps {
  annotations: Annotation[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  sort: AnnotationSort;
  onSort: (column: AnnotationSortKey) => void;
  isAllSelected: boolean;
  isIndeterminate: boolean;
  loading: boolean;
  fetching?: boolean;
  onEdit: (anno: Annotation) => void;
  /** Row shown in the side panel. */
  focusedId?: string | null;
  onFocusRow?: (id: string) => void;
  /** Opens the project; with an annotation, on that annotation. */
  onProjectClick: (
    projectId: string | number,
    canvasId?: string,
    annotation?: Annotation,
  ) => void;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  searchQuery: string;
  selected: Set<string>;
  userProjects: Project[];
  onAccept?: (anno: Annotation) => void;
  onReject?: (anno: Annotation) => void;
  actionsDisabled?: boolean;
  /** Shown when there is no annotation (default: a short sentence). */
  emptyState?: ReactNode;
  /** Room at the right of the pagination, for the page's round button. */
  paginationEndSpace?: boolean;
}

const canEditAnnotation = (
  anno: Annotation,
  projectsMap: Map<string, Project>,
): boolean => {
  const project = projectsMap.get(String(anno.projectId));
  if (!project?.rights) return false;
  return (
    project.rights === ITEM_RIGHTS.ADMIN ||
    project.rights === ITEM_RIGHTS.EDITOR
  );
};

export const AnnotationTable = ({
  annotations,
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  sort,
  onSort,
  loading,
  fetching = false,
  selected,
  searchQuery,
  isAllSelected,
  isIndeterminate,
  onEdit,
  focusedId = null,
  onFocusRow,
  onToggleSelectAll,
  onToggleSelect,
  onProjectClick,
  userProjects,
  onAccept,
  onReject,
  actionsDisabled,
  emptyState,
  paginationEndSpace = false,
}: AnnotationTableProps) => {
  const { t } = useTranslation();

  const projectsMap = useMemo(
    () => new Map(userProjects.map((p) => [String(p.id), p])),
    [userProjects],
  );
  const canvasNames = useCanvasNames(annotations, projectsMap);

  const rowIds = useMemo(
    () => annotations.map((anno, index) => getAnnotationId(anno, index)),
    [annotations],
  );
  const virtual = !loading && annotations.length > VIRTUALIZE_ABOVE;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: virtual ? annotations.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    getItemKey: (index) => rowIds[index],
    overscan: OVERSCAN,
  });

  // Keyboard navigation (J/K) onto a row out of view: render it, in view.
  // (A rendered row scrolls itself into view.)
  const focusedIndex = focusedId ? rowIds.indexOf(focusedId) : -1;
  useEffect(() => {
    if (virtual && focusedIndex >= 0)
      virtualizer.scrollToIndex(focusedIndex, { align: 'auto' });
  }, [virtual, focusedIndex, virtualizer]);

  // Another page: back to its top.
  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: 0 });
  }, [page, pageSize]);

  const renderRow = (anno: Annotation, index: number) => {
    const id = rowIds[index];
    const canvasId = getAnnotationCanvasId(anno);
    return (
      <AnnotationTableRow
        key={id}
        anno={anno}
        id={id}
        index={index}
        measureRef={virtual ? virtualizer.measureElement : undefined}
        canEdit={canEditAnnotation(anno, projectsMap)}
        project={projectsMap.get(String(anno.projectId))}
        canvasNames={
          canvasId
            ? canvasNames.get(canvasKey(anno.projectId, canvasId))
            : undefined
        }
        isSelected={selected.has(id)}
        searchQuery={searchQuery}
        onEdit={(_, row) => onEdit(row)}
        focused={focusedId === id}
        onFocusRow={onFocusRow}
        onToggleSelect={onToggleSelect}
        onProjectClick={onProjectClick}
        onAccept={onAccept}
        onReject={onReject}
        actionsDisabled={actionsDisabled}
      />
    );
  };

  const virtualRows = virtual ? virtualizer.getVirtualItems() : [];
  const spaceAbove = virtualRows[0]?.start ?? 0;
  const spaceBelow = virtual
    ? virtualizer.getTotalSize() - (virtualRows.at(-1)?.end ?? 0)
    : 0;
  /** Empty row standing for the rows not rendered. */
  const spacer = (height: number, testId: string) =>
    height > 0 ? (
      <TableRow aria-hidden data-testid={testId} sx={{ height }}>
        <TableCell colSpan={COLUMN_COUNT} sx={{ p: 0, border: 0 }} />
      </TableRow>
    ) : null;

  return (
    <Paper sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {fetching && !loading && <LinearProgress />}
      <TableContainer
        ref={scrollRef}
        data-testid="annotation-table-scroll"
        sx={{ flex: '0 1 auto', minHeight: 0, overflow: 'auto' }}
      >
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <Checkbox
                  size="small"
                  checked={isAllSelected}
                  indeterminate={isIndeterminate}
                  onChange={onToggleSelectAll}
                  slotProps={{
                    input: { 'aria-label': t('annotations.selectPage') },
                  }}
                />
              </TableCell>
              {COLUMNS.map(({ id, labelKey, sx, sortKey }) => (
                <TableCell key={id} sx={sx}>
                  {sortKey ? (
                    <TableSortLabel
                      active={sort.column === sortKey}
                      direction={
                        sort.column === sortKey ? sort.direction : 'desc'
                      }
                      onClick={() => onSort(sortKey)}
                    >
                      {t(labelKey)}
                    </TableSortLabel>
                  ) : (
                    t(labelKey)
                  )}
                </TableCell>
              ))}
              <TableCell>{t('annotations.actions')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={COLUMN_COUNT} align="center" sx={{ py: 3 }}>
                  <CircularProgress />
                </TableCell>
              </TableRow>
            ) : virtual ? (
              <>
                {spacer(spaceAbove, 'rows-above')}
                {virtualRows.map(({ index }) =>
                  renderRow(annotations[index], index),
                )}
                {spacer(spaceBelow, 'rows-below')}
              </>
            ) : annotations.length > 0 ? (
              annotations.map(renderRow)
            ) : (
              <TableRow>
                <TableCell colSpan={COLUMN_COUNT} align="center">
                  {emptyState ?? t('annotations.noAnnotations')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={total}
        page={total === 0 ? 0 : page}
        rowsPerPage={pageSize}
        rowsPerPageOptions={PAGE_SIZES}
        onPageChange={(_, next) => onPageChange(next)}
        onRowsPerPageChange={(e) => onPageSizeChange(Number(e.target.value))}
        labelRowsPerPage={t('annotations.rowsPerPage')}
        sx={{
          flexShrink: 0,
          // Narrow table (side panel open): wrap, so no button is cut off.
          '& .MuiTablePagination-toolbar': {
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            ...(paginationEndSpace && { pr: 10 }),
          },
          '& .MuiTablePagination-spacer': { display: 'none' },
        }}
      />
    </Paper>
  );
};
