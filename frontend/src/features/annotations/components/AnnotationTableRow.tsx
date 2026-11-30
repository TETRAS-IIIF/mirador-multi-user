import {
  Box,
  Checkbox,
  IconButton,
  Link,
  TableCell,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { HighlightText } from './HighlightText';
import { AnnotationBodyContent } from './AnnotationBodyContent';
import { AnnotationBodyTags } from './AnnotationBodyTags';
import { Annotation } from '../types.ts';
import { AnnotationOriginCell } from './AnnotationOriginCell';
import { canvasFallbackName, CanvasNames } from '../regionPreview';
import {
  formatAnnotationDate,
  getAnnotationCanvasId,
} from '../annotationUtils.ts';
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
  /** Opens the project; with an annotation, on that annotation. */
  onProjectClick: (
    projectId: string | number,
    canvasId?: string,
    annotation?: Annotation,
  ) => void;
  onEdit: (id: string, anno: Annotation) => void;
  /** Drafts only: publish it / delete it. */
  onAccept?: (anno: Annotation) => void;
  onReject?: (anno: Annotation) => void;
  actionsDisabled?: boolean;
  /** Labels of the canvas and its manifest, when known. */
  canvasNames?: CanvasNames;
  /** Shown in the side panel. */
  focused?: boolean;
  /** Click on the row: show it in the side panel (else: toggle selection). */
  onFocusRow?: (id: string) => void;
}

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
  onAccept,
  onReject,
  actionsDisabled = false,
  canvasNames,
  focused = false,
  onFocusRow,
}: AnnotationTableRowProps) => {
  const rowRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    // Keyboard navigation: keep the row in view.
    if (focused) rowRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focused]);
  const { t } = useTranslation();
  const canvasId = getAnnotationCanvasId(anno);

  return (
    <TableRow
      ref={rowRef}
      selected={isSelected}
      onClick={() => (onFocusRow ? onFocusRow(id) : onToggleSelect(id))}
      aria-current={focused ? 'true' : undefined}
      data-testid="annotation-row"
      sx={{
        cursor: 'pointer',
        ...(focused && {
          outline: (theme) => `2px solid ${theme.palette.primary.main}`,
          outlineOffset: -2,
        }),
      }}
    >
      <TableCell padding="checkbox">
        <Checkbox
          checked={isSelected}
          onChange={() => onToggleSelect(id)}
          onClick={(e) => e.stopPropagation()}
        />
      </TableCell>
      <TableCell>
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
            <AnnotationBodyContent body={anno.body} searchQuery={searchQuery} />
          </div>
        </Tooltip>
        <Box sx={{ mt: 0.5 }}>
          <AnnotationBodyTags
            body={anno.body}
            searchQuery={searchQuery}
            hideEmpty
          />
        </Box>
      </TableCell>
      <TableCell sx={{ maxWidth: 260 }}>
        <Link
          component="button"
          type="button"
          title={t('annotations.panel.open')}
          onClick={(e) => {
            e.stopPropagation();
            onProjectClick(anno.projectId, canvasId, anno);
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
            text={anno.projectName || String(anno.projectId)}
            highlight={searchQuery}
          />
        </Link>
        {canvasId && (
          <Tooltip title={canvasId}>
            <Typography
              variant="caption"
              color="text.secondary"
              component="p"
              noWrap
              data-testid="canvas-name"
            >
              {[
                canvasNames?.manifest,
                canvasNames?.canvas ?? canvasFallbackName(canvasId),
              ]
                .filter(Boolean)
                .join(' › ')}
            </Typography>
          </Tooltip>
        )}
      </TableCell>
      <TableCell>
        <HighlightText
          text={anno.creator || t('annotations.unknown')}
          highlight={searchQuery}
        />
      </TableCell>
      <TableCell sx={{ whiteSpace: 'nowrap' }}>
        {formatAnnotationDate(anno) || '–'}
      </TableCell>
      <TableCell>
        <AnnotationOriginCell anno={anno} />
      </TableCell>
      <TableCell sx={{ whiteSpace: 'nowrap', px: 0.5 }}>
        {canEdit && anno.mmu?.status === 'draft' && onAccept && (
          <Tooltip title={t('annotations.review.accept')}>
            <span>
              <IconButton
                size="small"
                color="success"
                disabled={actionsDisabled}
                aria-label={t('annotations.review.accept')}
                onClick={(e) => {
                  e.stopPropagation();
                  onAccept(anno);
                }}
              >
                <CheckIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
        {canEdit && anno.mmu?.status === 'draft' && onReject && (
          <Tooltip title={t('annotations.review.reject')}>
            <span>
              <IconButton
                size="small"
                color="error"
                disabled={actionsDisabled}
                aria-label={t('annotations.review.reject')}
                onClick={(e) => {
                  e.stopPropagation();
                  onReject(anno);
                }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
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
