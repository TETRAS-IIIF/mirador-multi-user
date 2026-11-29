import {
  Checkbox,
  CircularProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
} from '@mui/material';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getAnnotationId } from '../annotationUtils.ts';
import { AnnotationTableRow } from './AnnotationTableRow';
import { Annotation, AnnotationBody } from '../hooks/useAnnotationFilters.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import { Project } from '../../projects/types/types.ts';
import { AnnotationEditModal } from './AnnotationEditModal.tsx';
import { updateAnnotation } from '../../mirador/api/annotationApi.ts';
import toast from 'react-hot-toast';

enum SortableColumn {
  Project = 'project',
  Date = 'date',
  Creator = 'creator',
  Motivation = 'motivation',
  Content = 'content',
  Tags = 'tags',
  Rights = 'rights',
}

type SortDirection = 'asc' | 'desc';

interface SortState {
  column: SortableColumn | null;
  direction: SortDirection;
}

interface ColumnDef {
  id: SortableColumn;
  labelKey: string;
  sx?: object;
  getValue: (anno: Annotation) => string;
}

interface AnnotationTableProps {
  annotations: Annotation[];
  isAllSelected: boolean;
  isIndeterminate: boolean;
  loading: boolean;
  onAnnotationUpdated?: (id: string, updated: Annotation) => void;
  onProjectClick: (projectId: string | number, canvasId?: string) => void;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  searchQuery: string;
  selected: Set<string>;
  userProjects: Project[];
}

const getBodyValue = (body?: AnnotationBody | AnnotationBody[]): string => {
  if (!body) return '';
  const bodyArray = Array.isArray(body) ? body : [body];
  return bodyArray
    .filter((b) => b?.purpose !== 'tagging')
    .map((b) => b?.value ?? '')
    .join(' ');
};

const getTagsValue = (body?: AnnotationBody | AnnotationBody[]): string => {
  if (!body) return '';
  const bodyArray = Array.isArray(body) ? body : [body];
  return bodyArray
    .filter((b) => b?.purpose === 'tagging')
    .map((b) => b?.value ?? '')
    .join(', ')
    .toLowerCase();
};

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

const getRightsValue = (
  anno: Annotation,
  projectsMap: Map<string, Project>,
): string => (canEditAnnotation(anno, projectsMap) ? 'edit' : 'read');

const parseDate = (dateStr: string): number => {
  if (!dateStr) return 0;
  const [datePart, timePart] = dateStr.split(' ');
  const [day, month, year] = datePart.split('/');
  const [hours, minutes] = (timePart ?? '00:00').split(':');
  return new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hours),
    Number(minutes),
  ).getTime();
};

export const AnnotationTable = ({
  annotations,
  loading,
  selected,
  searchQuery,
  isAllSelected,
  isIndeterminate,
  onAnnotationUpdated,
  onToggleSelectAll,
  onToggleSelect,
  onProjectClick,
  userProjects,
}: AnnotationTableProps) => {
  const { t } = useTranslation();

  const [sortState, setSortState] = useState<SortState>({
    column: null,
    direction: 'asc',
  });

  const projectsMap = useMemo(
    () => new Map(userProjects.map((p) => [String(p.id), p])),
    [userProjects],
  );

  const columns = useMemo<ColumnDef[]>(
    () => [
      {
        id: SortableColumn.Project,
        labelKey: 'annotations.project',
        getValue: (anno) => anno.projectName ?? String(anno.projectId ?? ''),
      },
      {
        id: SortableColumn.Date,
        labelKey: 'annotations.date',
        sx: { minWidth: 120 },
        getValue: (anno) => anno.creationDate ?? '',
      },
      {
        id: SortableColumn.Creator,
        labelKey: 'annotations.creator',
        getValue: (anno) => anno.creator ?? '',
      },
      {
        id: SortableColumn.Motivation,
        labelKey: 'annotations.motivation',
        getValue: (anno) => anno.motivation ?? '',
      },
      {
        id: SortableColumn.Content,
        labelKey: 'annotations.content',
        sx: { width: '40%' },
        getValue: (anno) => getBodyValue(anno.body),
      },
      {
        id: SortableColumn.Tags,
        labelKey: 'annotations.tags',
        sx: { width: '20%' },
        getValue: (anno) => getTagsValue(anno.body),
      },
      {
        id: SortableColumn.Rights,
        labelKey: 'annotations.rights',
        sx: { minWidth: 100 },
        getValue: (anno) => getRightsValue(anno, projectsMap),
      },
    ],
    [projectsMap],
  );

  const columnMap = useMemo(
    () => new Map(columns.map((col) => [col.id, col])),
    [columns],
  );

  const handleSort = (column: SortableColumn) => {
    setSortState((prev) => ({
      column,
      direction:
        prev.column === column && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const sortedAnnotations = useMemo(() => {
    if (!sortState.column) return annotations;

    const col = columnMap.get(sortState.column);
    if (!col) return annotations;

    return [...annotations].sort((a, b) => {
      let comparison = 0;

      if (sortState.column === SortableColumn.Date) {
        comparison =
          parseDate(a.creationDate ?? '') - parseDate(b.creationDate ?? '');
      } else {
        const aVal = col.getValue(a).toLowerCase();
        const bVal = col.getValue(b).toLowerCase();
        comparison = aVal.localeCompare(bVal);
      }

      return sortState.direction === 'asc' ? comparison : -comparison;
    });
  }, [annotations, sortState, columnMap]);

  const [editTarget, setEditTarget] = useState<{
    id: string;
    anno: Annotation;
  } | null>(null);

  const handleEdit = (id: string, anno: Annotation) => {
    setEditTarget({ id, anno });
  };

  const handleSave = async (edited: Annotation) => {
    if (!editTarget) return;

    if (!editTarget.anno.id) {
      toast.error(t('annotations.errors.noAnnotationPageId'));
      return;
    }

    // Only this annotation is updated: the other annotations of the canvas
    // stay as they are. projectId/projectName are table-only fields.
    const stored: Record<string, unknown> = { ...editTarget.anno };
    delete stored.projectId;
    delete stored.projectName;
    const content = {
      ...stored,
      motivation:
        edited.motivation ?? editTarget.anno.motivation ?? 'commenting',
      body: edited.body,
      target: edited.target,
    };

    try {
      await updateAnnotation(
        Number(edited.projectId),
        String(editTarget.anno.id),
        { content },
      );

      const merged: Annotation = {
        ...editTarget.anno,
        body: edited.body,
        target: edited.target,
        motivation: edited.motivation ?? editTarget.anno.motivation,
        projectId: edited.projectId,
      };

      onAnnotationUpdated?.(editTarget.id, merged);
      toast.success(t('annotations.saveSuccess'));
      setEditTarget(null);
    } catch (e) {
      console.error(e);
      toast.error(t('annotations.errors.saveFailed'));
    }
  };

  return (
    <TableContainer component={Paper}>
      <Table>
        <TableHead>
          <TableRow>
            <TableCell padding="checkbox">
              <Checkbox
                checked={isAllSelected}
                indeterminate={isIndeterminate}
                onChange={onToggleSelectAll}
              />
            </TableCell>
            {columns.map(({ id, labelKey, sx }) => (
              <TableCell key={id} sx={sx}>
                <TableSortLabel
                  active={sortState.column === id}
                  direction={
                    sortState.column === id ? sortState.direction : 'asc'
                  }
                  onClick={() => handleSort(id)}
                >
                  {t(labelKey)}
                </TableSortLabel>
              </TableCell>
            ))}
            <TableCell>{t('annotations.actions')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={8} align="center" sx={{ py: 3 }}>
                <CircularProgress />
              </TableCell>
            </TableRow>
          ) : sortedAnnotations.length > 0 ? (
            sortedAnnotations.map((anno, index) => {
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
                  onEdit={handleEdit}
                  onToggleSelect={onToggleSelect}
                  onProjectClick={onProjectClick}
                />
              );
            })
          ) : (
            <TableRow>
              <TableCell colSpan={8} align="center">
                {t('annotations.noAnnotations')}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <AnnotationEditModal
        open={editTarget !== null}
        annotation={editTarget?.anno ?? null}
        annotationId={editTarget?.id ?? null}
        onClose={() => setEditTarget(null)}
        onSave={handleSave}
      />
    </TableContainer>
  );
};
