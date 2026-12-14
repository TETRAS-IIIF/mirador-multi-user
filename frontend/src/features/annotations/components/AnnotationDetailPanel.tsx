import {
  Alert,
  Box,
  Button,
  Divider,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import { useTranslation } from 'react-i18next';
import { uncertainty } from '../../assistant/uncertainty';
import { sources } from '../sources';
import { SourceLinks } from './SourceLinks';
import { Project } from '../../projects/types/types';
import {
  formatAnnotationDate,
  getCanvasIdFromTarget,
  toContent,
} from '../annotationUtils';
import { descriptionOf } from '../descriptionEdit';
import { creatorName, provenanceLabel } from '../provenance';
import { Annotation } from '../types';
import { AnnotationBodyContent } from './AnnotationBodyContent';
import { AnnotationBodyTags } from './AnnotationBodyTags';
import { AnnotationOriginCell } from './AnnotationOriginCell';
import { AnnotationRegionPreview } from './AnnotationRegionPreview';
import { AnnotationChanges } from './AnnotationChanges';
import { TagEditor } from './TagEditor';
import { DescriptionEditor } from './DescriptionEditor';

/** Width of the panel: the two preview panes plus padding. */
export const DETAIL_PANEL_WIDTH = 580;

interface AnnotationDetailPanelProps {
  anno: Annotation;
  project?: Project;
  canEdit: boolean;
  position: { index: number; total: number };
  busy?: boolean;
  searchQuery: string;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onAccept: () => void;
  onReject: () => void;
  onEdit: () => void;
  onOpen: () => void;
  tagSuggestions?: string[];
  onTagsChange?: (add: string[], remove: string[]) => void;
  /** The description is being edited in place. */
  editingDescription?: boolean;
  /** Starts editing the description in place (D, or a click on it). */
  onEditDescription?: () => void;
  onCancelDescription?: () => void;
  onSaveDescription?: (text: string) => void;
}

const Shortcut = ({ children }: { children: string }) => (
  <Box
    component="kbd"
    sx={{
      px: 0.5,
      border: 1,
      borderColor: 'divider',
      borderRadius: 0.5,
      fontSize: '0.75em',
      fontFamily: 'monospace',
    }}
  >
    {children}
  </Box>
);

/**
 * The annotation shown on the right of the table: canvas and zoom on the
 * region, full text, tags, the assistant's note, and the review actions.
 */
export const AnnotationDetailPanel = ({
  anno,
  project,
  canEdit,
  position,
  busy = false,
  searchQuery,
  onClose,
  onPrevious,
  onNext,
  onAccept,
  onReject,
  onEdit,
  onOpen,
  tagSuggestions = [],
  onTagsChange,
  editingDescription = false,
  onEditDescription,
  onCancelDescription,
  onSaveDescription,
}: AnnotationDetailPanelProps) => {
  const { t } = useTranslation();
  const draft = anno.mmu?.status === 'draft';
  const note = uncertainty(anno as unknown as Record<string, unknown>);
  const cited = sources(anno as unknown as Record<string, unknown>);
  const provenance = provenanceLabel(
    anno.mmu,
    anno as unknown as Record<string, unknown>,
    t,
  );
  const target = Array.isArray(anno.target) ? anno.target[0] : anno.target;
  const canvasId = getCanvasIdFromTarget(target);
  const description =
    canEdit && onEditDescription && onSaveDescription
      ? descriptionOf(toContent(anno))
      : null;

  return (
    <Paper
      data-testid="annotation-detail-panel"
      aria-label={t('annotations.panel.title')}
      sx={{
        width: DETAIL_PANEL_WIDTH,
        flexShrink: 0,
        alignSelf: 'flex-start',
        boxSizing: 'border-box',
        maxHeight: '100%',
        overflowY: 'auto',
        p: 1.5,
        // Its end can be scrolled clear of the page's round button.
        pb: 9,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography variant="subtitle1" sx={{ flexGrow: 1 }} noWrap>
          {anno.projectName ?? `#${anno.projectId}`}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {t('annotations.panel.position', {
            index: position.index + 1,
            total: position.total,
          })}
        </Typography>
        <Tooltip title={`${t('annotations.panel.previous')} (K)`}>
          <span>
            <IconButton
              size="small"
              onClick={onPrevious}
              disabled={position.index === 0}
              aria-label={t('annotations.panel.previous')}
            >
              <KeyboardArrowUpIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={`${t('annotations.panel.next')} (J)`}>
          <span>
            <IconButton
              size="small"
              onClick={onNext}
              disabled={position.index >= position.total - 1}
              aria-label={t('annotations.panel.next')}
            >
              <KeyboardArrowDownIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={`${t('annotations.panel.close')} (Esc)`}>
          <IconButton
            size="small"
            onClick={onClose}
            aria-label={t('annotations.panel.close')}
          >
            <CloseIcon />
          </IconButton>
        </Tooltip>
      </Box>

      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          flexWrap: 'wrap',
          mb: 1,
        }}
      >
        <AnnotationOriginCell anno={anno} />
        <Typography variant="caption" color="text.secondary">
          {[
            creatorName(anno.creator),
            formatAnnotationDate(anno),
            anno.motivation,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Typography>
      </Box>
      {provenance && (
        <Typography
          variant="caption"
          color="text.secondary"
          component="p"
          sx={{ mb: 1 }}
          data-testid="panel-provenance"
        >
          {provenance}
        </Typography>
      )}

      <AnnotationRegionPreview anno={anno} project={project} />

      {canvasId && (
        <Typography
          variant="caption"
          color="text.secondary"
          component="p"
          sx={{ mt: 0.5, wordBreak: 'break-all' }}
        >
          {canvasId}
        </Typography>
      )}

      <Divider sx={{ my: 1 }} />

      {note && (
        <Alert
          severity="warning"
          sx={{ mb: 1 }}
          data-testid="panel-uncertainty"
        >
          {note}
        </Alert>
      )}

      {description && editingDescription ? (
        <DescriptionEditor
          initial={description}
          busy={busy}
          onSave={(text) => onSaveDescription?.(text)}
          onCancel={() => onCancelDescription?.()}
        />
      ) : description ? (
        <Tooltip
          title={`${t('annotations.descriptionEdit.start')} (D)`}
          placement="top-start"
        >
          <Box
            role="button"
            tabIndex={0}
            aria-label={t('annotations.descriptionEdit.start')}
            data-testid="panel-description"
            onClick={(e) => {
              // A link in the text still opens.
              if ((e.target as Element).closest('a')) return;
              onEditDescription?.();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onEditDescription?.();
              }
            }}
            sx={{
              cursor: 'text',
              borderRadius: 1,
              m: -0.5,
              p: 0.5,
              '&:hover, &:focus-visible': {
                bgcolor: 'action.hover',
                outline: 'none',
              },
            }}
          >
            {description.text ? (
              <AnnotationBodyContent
                body={anno.body}
                searchQuery={searchQuery}
              />
            ) : (
              <Typography variant="body2" color="text.secondary">
                {t('annotations.descriptionEdit.empty')}
              </Typography>
            )}
          </Box>
        </Tooltip>
      ) : (
        <AnnotationBodyContent body={anno.body} searchQuery={searchQuery} />
      )}
      <Box sx={{ mt: 1 }}>
        {canEdit && onTagsChange ? (
          <TagEditor
            anno={anno}
            suggestions={tagSuggestions}
            disabled={busy}
            onChange={onTagsChange}
          />
        ) : (
          <AnnotationBodyTags body={anno.body} searchQuery={searchQuery} />
        )}
      </Box>

      {cited.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <SourceLinks
            title={t('annotations.sources.title')}
            sources={cited}
            testId="panel-sources"
          />
        </Box>
      )}

      {anno.mmu?.hasOriginal && (
        <Box sx={{ mt: 1.5 }}>
          <Typography variant="subtitle2" gutterBottom>
            {t('annotations.changes.title')}
          </Typography>
          <AnnotationChanges anno={anno} />
        </Box>
      )}

      <Divider sx={{ my: 1 }} />

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        {/* The review views' order: Accept, Edit, Reject. */}
        {canEdit && draft && (
          <Button
            size="small"
            variant="contained"
            color="success"
            startIcon={<CheckIcon />}
            onClick={onAccept}
            disabled={busy}
          >
            {t('assistant.accept')} <Shortcut>A</Shortcut>
          </Button>
        )}
        {canEdit && (
          <Button
            size="small"
            variant="outlined"
            startIcon={<EditIcon />}
            onClick={onEdit}
            disabled={busy}
          >
            {t('reviewQueue.edit')} <Shortcut>E</Shortcut>
          </Button>
        )}
        {canEdit && draft && (
          <Button
            size="small"
            variant="outlined"
            color="error"
            startIcon={<CloseIcon />}
            onClick={onReject}
            disabled={busy}
          >
            {t('assistant.reject')} <Shortcut>R</Shortcut>
          </Button>
        )}
        <Button size="small" startIcon={<OpenInNewIcon />} onClick={onOpen}>
          {t('annotations.panel.open')} <Shortcut>O</Shortcut>
        </Button>
      </Stack>

      <Typography
        variant="caption"
        color="text.secondary"
        component="p"
        sx={{ mt: 1 }}
      >
        {t('shortcutHelp.reviewHint')}
      </Typography>
    </Paper>
  );
};
