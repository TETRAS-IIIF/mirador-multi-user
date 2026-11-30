import {
  Checkbox,
  Chip,
  IconButton,
  Link,
  TableCell,
  TableRow,
  Tooltip,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import { useTranslation } from 'react-i18next';
import { HighlightText } from './HighlightText';
import { AnnotationBodyContent } from './AnnotationBodyContent';
import { AnnotationBodyTags } from './AnnotationBodyTags';
import { Annotation } from '../types.ts';
import { AnnotationOriginCell } from './AnnotationOriginCell';
import { formatAnnotationDate } from '../annotationUtils.ts';
import { Project } from '../../projects/types/types';
import { AnnotationRegionPreview } from './AnnotationRegionPreview';

interface AnnotationTableRowProps {
  anno: Annotation;
  canEdit: boolean;
  id: string;
  project?: Project;
  isSelected: boolean;
  searchQuery: string;
  onToggleSelect: (id: string) => void;
  onProjectClick: (projectId: string | number, canvasId?: string) => void;
  onEdit: (id: string, anno: Annotation) => void;
}

const extractCanvasId = (anno: Annotation): string | undefined => {
  const target: any = (anno as any).target;
  if (!target) return (anno as any).canvasId;
  if (typeof target === 'string') return target.split('#')[0];
  if (target.source) {
    return typeof target.source === 'string' ? target.source : target.source.id;
  }
  if (target.id) return target.id.split('#')[0];
  return (anno as any).canvasId;
};

export const AnnotationTableRow = ({
  anno,
  canEdit,
  id,
  project,
  isSelected,
  searchQuery,
  onToggleSelect,
  onProjectClick,
  onEdit,
}: AnnotationTableRowProps) => {
  const { t } = useTranslation();
  const canvasId = extractCanvasId(anno);

  return (
    <TableRow
      selected={isSelected}
      onClick={() => onToggleSelect(id)}
      sx={{ cursor: 'pointer' }}
    >
      <TableCell padding="checkbox">
        <Checkbox
          checked={isSelected}
          onChange={() => onToggleSelect(id)}
          onClick={(e) => e.stopPropagation()}
        />
      </TableCell>
      <TableCell>
        <Link
          component="button"
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onProjectClick(anno.projectId);
          }}
          sx={{
            textAlign: 'left',
            cursor: 'pointer',
            background: 'none',
            border: 'none',
            padding: 0,
          }}
        >
          <HighlightText
            text={anno.projectName! || anno.projectId.toString()!}
            highlight={searchQuery}
          />
        </Link>
      </TableCell>
      <TableCell>{formatAnnotationDate(anno) || 'N/A'}</TableCell>
      <TableCell>
        <HighlightText
          text={anno.creator || t('annotations.unknown')}
          highlight={searchQuery}
        />
      </TableCell>
      <TableCell>
        <HighlightText text={anno.motivation!} highlight={searchQuery} />
      </TableCell>
      <TableCell
        onClick={(e) => {
          e.stopPropagation();
          onProjectClick(anno.projectId, canvasId);
        }}
      >
        <Tooltip
          title={<AnnotationRegionPreview anno={anno} project={project} />}
          placement="bottom-start"
          followCursor
          enterDelay={300}
          enterNextDelay={300}
          slotProps={{
            tooltip: {
              sx: {
                maxWidth: 'none',
                p: 0.5,
                bgcolor: 'background.paper',
                color: 'text.primary',
                boxShadow: 4,
              },
            },
          }}
        >
          <div>
            <AnnotationBodyContent
              body={anno.body}
              searchQuery={searchQuery}
              clickable
            />
          </div>
        </Tooltip>
      </TableCell>
      <TableCell>
        <AnnotationBodyTags body={anno.body} searchQuery={searchQuery} />
      </TableCell>
      <TableCell>
        <AnnotationOriginCell anno={anno} />
      </TableCell>
      <TableCell>
        <Chip
          label={t(canEdit ? 'annotations.canEdit' : 'annotations.readOnly')}
          color={canEdit ? 'primary' : 'default'}
          size="small"
          variant="outlined"
        />
      </TableCell>
      <TableCell padding="checkbox">
        {canEdit && (
          <Tooltip title={t('annotations.editAnnotation')}>
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onEdit(id, anno);
              }}
            >
              <EditIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </TableCell>
    </TableRow>
  );
};
