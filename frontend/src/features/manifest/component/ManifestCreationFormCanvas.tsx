import { FieldForm } from '../../../components/elements/FieldForm';
import {
  Box,
  Button,
  Grid,
  IconButton,
  Paper,
  Radio,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import CloseIcon from '@mui/icons-material/Close';
import AddIcon from '@mui/icons-material/Add';
import LayersIcon from '@mui/icons-material/Layers';
import {
  ChangeEvent,
  DragEvent,
  KeyboardEvent,
  ReactNode,
  useState,
} from 'react';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { MediaImageThumbnail } from './MediaImageThumbnail';
import { MediaVideoThumbnail } from './MediaVideoThumbnail';
import { IIIFCanvases, MediaField } from './ManifestCreationForm';
import { canAddLayer } from '../utils/canvasLayers.ts';
import { DraftChip } from './DraftChip.tsx';
import {
  type DraggedMedia,
  isMediaDrag,
  readDraggedMedia,
} from '../utils/mediaToCanvas.ts';

type TFunction = {
  (key: string): string;
  (key: string, options?: Record<string, number>): string;
};

interface ManifestCreationFormCanvasProps {
  canvas: IIIFCanvases;
  canvasIndex: number;
  /** How many canvases the list holds (to disable "Move down" on the last). */
  canvasCount: number;
  t: TFunction;
  handleMediaURLChange: (mediaIndex: number, mediaURL: string) => Promise<void>;
  handleRemoveCanvas: () => void;
  /** Moves the canvas to another position of the list. */
  onMove: (to: number) => void;
  /** A media dragged from the Media panel (or a link) dropped on the canvas. */
  onDropMedia: (media: DraggedMedia) => void;
  /** The drag handle, given by the sortable list. */
  dragHandle?: ReactNode;
  setMedia: (media: MediaField, mediaIndex: number) => void;
  onLabelChange: (label: string) => void;
  onAddLayer: () => void;
  onRemoveLayer: (mediaIndex: number) => void;
  onMoveLayer: (from: number, to: number) => void;
  onMakeDefault: (mediaIndex: number) => void;
}

interface LayerRowProps {
  media: MediaField;
  mediaIndex: number;
  layerCount: number;
  t: TFunction;
  onURLChange: (mediaURL: string) => Promise<void>;
  setMedia: (media: MediaField) => void;
  onRemove: () => void;
  onMove: (to: number) => void;
  onMakeDefault: () => void;
}

/** One media of a canvas; with several, one layer of a IIIF Choice. */
const LayerRow = ({
  media,
  mediaIndex,
  layerCount,
  t,
  onURLChange,
  setMedia,
  onRemove,
  onMove,
  onMakeDefault,
}: LayerRowProps) => {
  const [isMediaLoading, setIsMediaLoading] = useState(false);
  const layered = layerCount > 1;

  const onMediaURLChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setIsMediaLoading(true);
    try {
      await onURLChange(e.target.value);
    } finally {
      setIsMediaLoading(false);
    }
  };

  return (
    <Grid
      container
      spacing={1}
      sx={{ alignItems: 'center' }}
      data-testid="canvas-layer"
    >
      {layered && (
        <Grid>
          <Stack direction="row" sx={{ alignItems: 'center' }}>
            <Tooltip title={t('defaultLayer')}>
              <Radio
                checked={mediaIndex === 0}
                onChange={onMakeDefault}
                slotProps={{
                  input: {
                    'aria-label': t('defaultLayer'),
                  },
                }}
              />
            </Tooltip>
            <IconButton
              size="small"
              aria-label={t('moveLayerUp')}
              disabled={mediaIndex === 0}
              onClick={() => onMove(mediaIndex - 1)}
            >
              <ArrowUpwardIcon fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              aria-label={t('moveLayerDown')}
              disabled={mediaIndex === layerCount - 1}
              onClick={() => onMove(mediaIndex + 1)}
            >
              <ArrowDownwardIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Grid>
      )}
      {layered && (
        <Grid size={{ xs: 12, md: 3 }}>
          <TextField
            label={t('layerLabel')}
            placeholder={t('layerLabelPlaceholder')}
            value={media.label ?? ''}
            onChange={(e) => setMedia({ ...media, label: e.target.value })}
            fullWidth
            size="small"
            slotProps={{ htmlInput: { maxLength: 255 } }}
          />
        </Grid>
      )}
      <Grid size="grow">
        <FieldForm
          name={media.title}
          placeholder={t('mediaLink')}
          label={t('mediaLink')}
          value={media.value}
          onChange={onMediaURLChange}
        />
      </Grid>
      {isMediaLoading && <h2>Loading ...</h2>}
      {media.value && !isMediaLoading && (
        <Grid>
          {media.type === MEDIA_TYPES.VIDEO && (
            <MediaVideoThumbnail media={media} setMedia={setMedia} />
          )}
          {media.type === MEDIA_TYPES.IMAGE && (
            <MediaImageThumbnail media={media} t={t} />
          )}
        </Grid>
      )}
      {layered && (
        <Grid>
          <IconButton aria-label={t('removeLayer')} onClick={onRemove}>
            <CloseIcon />
          </IconButton>
        </Grid>
      )}
    </Grid>
  );
};

export const ManifestCreationFormCanvas = ({
  canvas,
  canvasIndex,
  canvasCount,
  t,
  handleMediaURLChange,
  handleRemoveCanvas,
  onMove,
  onDropMedia,
  dragHandle,
  setMedia,
  onLabelChange,
  onAddLayer,
  onRemoveLayer,
  onMoveLayer,
  onMakeDefault,
}: ManifestCreationFormCanvasProps) => {
  const layered = canvas.media.length > 1;
  const [dropping, setDropping] = useState(false);
  const position = canvasIndex + 1;
  const isFirst = canvasIndex === 0;
  const isLast = canvasIndex === canvasCount - 1;

  // Alt+Up / Alt+Down move the canvas, as the buttons do.
  const handleKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowUp' && !isFirst) {
      event.preventDefault();
      onMove(canvasIndex - 1);
    } else if (event.key === 'ArrowDown' && !isLast) {
      event.preventDefault();
      onMove(canvasIndex + 1);
    }
  };

  const handleDragOver = (event: DragEvent) => {
    if (!isMediaDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDropping(true);
  };

  const handleDrop = (event: DragEvent) => {
    setDropping(false);
    const media = readDraggedMedia(event.dataTransfer);
    if (!media) return;
    event.preventDefault();
    // The list's drop zone must not add the same media again.
    event.stopPropagation();
    onDropMedia(media);
  };

  return (
    <Paper
      elevation={3}
      data-testid="canvas-item"
      aria-label={t('manifestWizard.canvasPosition', { index: position })}
      role="group"
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragLeave={() => setDropping(false)}
      onDrop={handleDrop}
      sx={{
        padding: 2,
        width: '100%',
        outline: dropping ? '3px dashed' : 'none',
        outlineColor: 'primary.main',
      }}
    >
      <Grid container sx={{ flexDirection: 'column' }} spacing={2}>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          {dragHandle}
          <Typography variant="subtitle2" sx={{ minWidth: 24 }}>
            {position}
          </Typography>
          <Tooltip title={t('manifestWizard.moveUpHelp')}>
            <span>
              <Button
                size="small"
                startIcon={<KeyboardArrowUpIcon />}
                disabled={isFirst}
                onClick={() => onMove(canvasIndex - 1)}
                aria-label={t('manifestWizard.moveCanvasUp', {
                  index: position,
                })}
              >
                {t('manifestWizard.moveUp')}
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={t('manifestWizard.moveDownHelp')}>
            <span>
              <Button
                size="small"
                startIcon={<KeyboardArrowDownIcon />}
                disabled={isLast}
                onClick={() => onMove(canvasIndex + 1)}
                aria-label={t('manifestWizard.moveCanvasDown', {
                  index: position,
                })}
              >
                {t('manifestWizard.moveDown')}
              </Button>
            </span>
          </Tooltip>
          <Box sx={{ flexGrow: 1 }} />
          {canvas.fromAssistant && <DraftChip t={t} />}
          <Button
            size="small"
            color="error"
            startIcon={<DeleteOutlineIcon />}
            onClick={handleRemoveCanvas}
          >
            {t('canvasRemoving', { index: position })}
          </Button>
        </Stack>
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            label={t('canvasLabel')}
            placeholder={t('canvasLabelPlaceholder', {
              index: position,
            })}
            value={canvas.label ?? ''}
            onChange={(e) => onLabelChange(e.target.value)}
            fullWidth
            slotProps={{ htmlInput: { maxLength: 255 } }}
          />
        </Grid>
        {layered && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <LayersIcon fontSize="small" color="action" />
            <Typography variant="caption" color="text.secondary">
              {t('layersHelp')}
            </Typography>
          </Stack>
        )}
        {canvas.media.map((media, mediaIndex) => (
          <LayerRow
            key={mediaIndex}
            media={media}
            mediaIndex={mediaIndex}
            layerCount={canvas.media.length}
            t={t}
            onURLChange={(url) => handleMediaURLChange(mediaIndex, url)}
            setMedia={(m) => setMedia(m, mediaIndex)}
            onRemove={() => onRemoveLayer(mediaIndex)}
            onMove={(to) => onMoveLayer(mediaIndex, to)}
            onMakeDefault={() => onMakeDefault(mediaIndex)}
          />
        ))}
        <Stack direction="row" spacing={2}>
          <Tooltip
            title={
              canAddLayer(canvas) ? t('addLayerHelp') : t('layersImagesOnly')
            }
          >
            <span>
              <Button
                startIcon={<AddIcon />}
                onClick={onAddLayer}
                disabled={!canAddLayer(canvas)}
              >
                {t('addLayer')}
              </Button>
            </span>
          </Tooltip>
        </Stack>
      </Grid>
    </Paper>
  );
};
