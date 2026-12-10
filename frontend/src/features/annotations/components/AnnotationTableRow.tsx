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
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { HighlightText } from './HighlightText';
import { AnnotationBodyContent } from './AnnotationBodyContent';
import { AnnotationBodyTags } from './AnnotationBodyTags';
import { Annotation } from '../types.ts';
import { AnnotationOriginCell } from './AnnotationOriginCell';
import { canvasFallbackName, CanvasNames } from '../regionPreview';
import {
  formatAnnotationDate,
  formatAnnotationShortDate,
  getAnnotationCanvasId,
} from '../annotationUtils.ts';
import { Project } from '../../projects/types/types';
import { creatorName } from '../provenance';
import { AnnotationRegionPreview } from './AnnotationRegionPreview';

interface AnnotationTableRowProps {
  anno: Annotation;
  canEdit: boolean;
  id: string;
  /** Position in the page, for a virtualized table. */
  index?: number;
  /** Measures the row's height (virtualized table). */
  measureRef?: (row: HTMLTableRowElement | null) => void;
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
  index,
  measureRef,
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
  const rowRef = useRef<HTMLTableRowElement | null>(null);
  const setRowRef = useCallback(
    (row: HTMLTableRowElement | null) => {
      rowRef.current = row;
      measureRef?.(row);
    },
    [measureRef],
  );
  useEffect(() => {
    // Keyboard navigation: keep the row in view.
    if (focused) rowRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focused]);
  const { t } = useTranslation();
  const canvasId = getAnnotationCanvasId(anno);
  const projectName = anno.projectName || String(anno.projectId);
  const creator = creatorName(anno.creator) || t('annotations.unknown');
  const fullDate = formatAnnotationDate(anno);
  const canvasLabel = canvasId
    ? [
        canvasNames?.manifest,
        canvasNames?.canvas ?? canvasFallbackName(canvasId),
      ]
        .filter(Boolean)
        .join(' › ')
    : '';

  return (
    <TableRow
      ref={setRowRef}
      data-index={index}
      selected={isSelected}
      onClick={() => (onFocusRow ? onFocusRow(id) : onToggleSelect(id))}
      aria-current={focused ? 'true' : undefined}
      data-testid="annotation-row"
      sx={{
        cursor: 'pointer',
        // Scrolled into view below the sticky column headers.
        scrollMarginTop: '48px',
        ...(focused && {
          outline: (theme) => `2px solid ${theme.palette.primary.main}`,
          outlineOffset: -2,
        }),
      }}
    >
      <TableCell padding="checkbox">
        <Checkbox
          size="small"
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
        <Box sx={{ mt: 0.25 }}>
          <AnnotationBodyTags
            body={anno.body}
            searchQuery={searchQuery}
            hideEmpty
          />
        </Box>
      </TableCell>
      <TableCell sx={{ maxWidth: 180 }}>
        <Tooltip title={projectName} describeChild placement="top-start">
          <Link
            component="button"
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onProjectClick(anno.projectId, canvasId, anno);
            }}
            sx={{
              display: 'block',
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              textAlign: 'left',
              cursor: 'pointer',
              background: 'none',
              border: 'none',
              padding: 0,
            }}
          >
            <HighlightText text={projectName} highlight={searchQuery} />
          </Link>
        </Tooltip>
        {canvasId && (
          <Tooltip
            title={
              <>
                {canvasLabel}
                <br />
                {canvasId}
              </>
            }
          >
            <Typography
              variant="caption"
              color="text.secondary"
              component="p"
              noWrap
              data-testid="canvas-name"
            >
              {canvasLabel}
            </Typography>
          </Tooltip>
        )}
      </TableCell>
      <TableCell sx={{ maxWidth: 110 }}>
        <Tooltip title={creator} describeChild placement="top-start">
          <Typography variant="body2" noWrap data-testid="creator-cell">
            <HighlightText text={creator} highlight={searchQuery} />
          </Typography>
        </Tooltip>
      </TableCell>
      <TableCell sx={{ whiteSpace: 'nowrap' }}>
        <Tooltip title={fullDate} describeChild placement="top-start">
          <span data-testid="date-cell">
            {formatAnnotationShortDate(anno) || '–'}
          </span>
        </Tooltip>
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
