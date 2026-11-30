import { FieldForm } from '../../../components/elements/FieldForm';
import {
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
import CloseIcon from '@mui/icons-material/Close';
import AddIcon from '@mui/icons-material/Add';
import LayersIcon from '@mui/icons-material/Layers';
import { ChangeEvent, useState } from 'react';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { MediaImageThumbnail } from './MediaImageThumbnail';
import { MediaVideoThumbnail } from './MediaVideoThumbnail';
import { IIIFCanvases, MediaField } from './ManifestCreationForm';
import { canAddLayer } from '../utils/canvasLayers.ts';
import { DraftChip } from './DraftChip.tsx';

type TFunction = {
  (key: string): string;
  (key: string, options?: Record<string, number>): string;
};

interface ManifestCreationFormCanvasProps {
  canvas: IIIFCanvases;
  canvasIndex: number;
  t: TFunction;
  handleMediaURLChange: (
    canvasIndex: number,
    mediaIndex: number,
    mediaURL: string,
  ) => Promise<void>;
  handleRemoveCanvas: (canvasIndex: number) => void;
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
  t,
  handleMediaURLChange,
  handleRemoveCanvas,
  setMedia,
  onLabelChange,
  onAddLayer,
  onRemoveLayer,
  onMoveLayer,
  onMakeDefault,
}: ManifestCreationFormCanvasProps) => {
  const layered = canvas.media.length > 1;

  return (
    <Grid key={canvasIndex}>
      <Paper elevation={3} sx={{ padding: 2, width: '100%' }}>
        <Grid container sx={{ flexDirection: 'column' }} spacing={2}>
          {canvas.fromAssistant && (
            <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
              <DraftChip t={t} />
            </Stack>
          )}
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              label={t('canvasLabel')}
              placeholder={t('canvasLabelPlaceholder', {
                index: canvasIndex + 1,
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
              onURLChange={(url) =>
                handleMediaURLChange(canvasIndex, mediaIndex, url)
              }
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
            <Button
              variant="contained"
              color="error"
              onClick={() => handleRemoveCanvas(canvasIndex)}
            >
              {t('canvasRemoving', { index: canvasIndex + 1 })}
            </Button>
          </Stack>
        </Grid>
      </Paper>
    </Grid>
  );
};
