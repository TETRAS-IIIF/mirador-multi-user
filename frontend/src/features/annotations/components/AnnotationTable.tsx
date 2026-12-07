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
import { useMemo } from 'react';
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
}: AnnotationTableProps) => {
  const { t } = useTranslation();

  const projectsMap = useMemo(
    () => new Map(userProjects.map((p) => [String(p.id), p])),
    [userProjects],
  );
  const canvasNames = useCanvasNames(annotations, projectsMap);

  return (
    <Paper>
      {fetching && !loading && <LinearProgress />}
      <TableContainer>
        <Table size="small">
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
            ) : annotations.length > 0 ? (
              annotations.map((anno, index) => {
                const id = getAnnotationId(anno, index);
                return (
                  <AnnotationTableRow
                    key={id}
                    anno={anno}
                    id={id}
                    canEdit={canEditAnnotation(anno, projectsMap)}
                    project={projectsMap.get(String(anno.projectId))}
                    canvasNames={(() => {
                      const canvasId = getAnnotationCanvasId(anno);
                      return canvasId
                        ? canvasNames.get(canvasKey(anno.projectId, canvasId))
                        : undefined;
                    })()}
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
              })
            ) : (
              <TableRow>
                <TableCell colSpan={COLUMN_COUNT} align="center">
                  {t('annotations.noAnnotations')}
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
      />
    </Paper>
  );
};
