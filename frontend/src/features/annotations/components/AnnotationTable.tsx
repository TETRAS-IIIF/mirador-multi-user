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
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { getAnnotationId, toContent } from '../annotationUtils.ts';
import { AnnotationTableRow } from './AnnotationTableRow';
import { Annotation } from '../types.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import { Project } from '../../projects/types/types.ts';
import { AnnotationEditModal } from './AnnotationEditModal.tsx';
import {
  AnnotationApiError,
  AnnotationSortKey,
  updateAnnotation,
} from '../../mirador/api/annotationApi.ts';
import { AnnotationSort } from '../hooks/useAnnotationSearch.ts';

interface ColumnDef {
  id: string;
  labelKey: string;
  sx?: object;
  /** Server sort key; columns without one are not sortable. */
  sortKey?: AnnotationSortKey;
}

const COLUMNS: ColumnDef[] = [
  { id: 'project', labelKey: 'annotations.project', sortKey: 'project' },
  { id: 'date', labelKey: 'annotations.date', sortKey: 'date' },
  { id: 'creator', labelKey: 'annotations.creator', sortKey: 'creator' },
  { id: 'motivation', labelKey: 'annotations.motivation' },
  { id: 'content', labelKey: 'annotations.content', sx: { width: '40%' } },
  { id: 'tags', labelKey: 'annotations.tags', sx: { width: '20%' } },
  { id: 'origin', labelKey: 'annotations.origin', sortKey: 'status' },
  { id: 'rights', labelKey: 'annotations.rights', sx: { minWidth: 100 } },
];

/** Checkbox + columns + actions. */
const COLUMN_COUNT = COLUMNS.length + 2;

const PAGE_SIZES = [25, 50, 100, 200];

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
  /** Something was saved: reload the page of results. */
  onChanged?: () => void;
  onProjectClick: (projectId: string | number, canvasId?: string) => void;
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
  onChanged,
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

  const [editTarget, setEditTarget] = useState<{
    id: string;
    anno: Annotation;
  } | null>(null);

  const handleSave = async (edited: Record<string, any>) => {
    if (!editTarget) return;
    const { anno } = editTarget;
    if (!anno.id) {
      toast.error(t('annotations.errors.noAnnotationPageId'));
      return;
    }

    // Only this annotation is updated; its id cannot change.
    const content = {
      ...toContent(edited),
      id: anno.id,
      motivation: edited.motivation ?? anno.motivation ?? 'commenting',
    };

    try {
      await updateAnnotation(Number(anno.projectId), String(anno.id), {
        content,
        expectedVersion: anno['mmu:version'],
      });
      toast.success(t('annotations.saveSuccess'));
      setEditTarget(null);
      onChanged?.();
    } catch (e) {
      console.error(e);
      toast.error(
        t(
          e instanceof AnnotationApiError && e.status === 409
            ? 'annotations.errors.changedMeanwhile'
            : 'annotations.errors.saveFailed',
        ),
      );
      if (e instanceof AnnotationApiError && e.status === 409) onChanged?.();
    }
  };

  return (
    <Paper>
      {fetching && !loading && <LinearProgress />}
      <TableContainer>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <Checkbox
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
                    isSelected={selected.has(id)}
                    searchQuery={searchQuery}
                    onEdit={(rowId, row) =>
                      setEditTarget({ id: rowId, anno: row })
                    }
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
      <AnnotationEditModal
        open={editTarget !== null}
        annotation={editTarget ? toContent(editTarget.anno) : null}
        annotationId={editTarget?.id ?? null}
        onClose={() => setEditTarget(null)}
        onSave={handleSave}
      />
    </Paper>
  );
};
