import { createElement, useEffect, useMemo, useState } from 'react';
import { Box, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Project } from '../../projects/types/types';
import {
  AnnotationRegion,
  CanvasPreview,
  formatSeconds,
  getAnnotationRegion,
  resolveCanvasPreview,
} from '../regionPreview';
import { Annotation } from '../hooks/useAnnotationFilters';

const WIDTH = 280;
const STROKE = '#ffeb3b';
const FILL = 'rgba(255, 235, 59, 0.25)';

interface AnnotationRegionPreviewProps {
  anno: Annotation;
  project?: Project;
}

type State =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'ready'; preview: CanvasPreview };

const RegionOverlay = ({
  region,
  width,
  height,
}: {
  region: AnnotationRegion;
  width: number;
  height: number;
}) => {
  const shapeProps = {
    fill: FILL,
    stroke: STROKE,
    strokeWidth: 2,
    vectorEffect: 'non-scaling-stroke',
  };
  const { xywh } = region;
  const scale = xywh?.percent
    ? { x: width / 100, y: height / 100 }
    : { x: 1, y: 1 };

  return (
    <svg
      data-testid="region-overlay"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
      }}
    >
      {region.shapes.length > 0
        ? region.shapes.map((shape, i) =>
            createElement(shape.tag, {
              key: i,
              ...shape.attrs,
              ...shapeProps,
            }),
          )
        : xywh && (
            <rect
              x={xywh.x * scale.x}
              y={xywh.y * scale.y}
              width={xywh.w * scale.x}
              height={xywh.h * scale.y}
              {...shapeProps}
            />
          )}
    </svg>
  );
};

export const AnnotationRegionPreview = ({
  anno,
  project,
}: AnnotationRegionPreviewProps) => {
  const { t } = useTranslation();
  const region = useMemo(() => getAnnotationRegion(anno), [anno]);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    setImageFailed(false);
    resolveCanvasPreview(region, project).then((preview) => {
      if (cancelled) return;
      setState(preview ? { status: 'ready', preview } : { status: 'notFound' });
    });
    return () => {
      cancelled = true;
    };
  }, [region, project]);

  const timeLabel = region.time
    ? region.time.end !== undefined
      ? `${formatSeconds(region.time.start)} – ${formatSeconds(region.time.end)}`
      : formatSeconds(region.time.start)
    : null;

  if (state.status === 'loading') {
    return (
      <Box
        sx={{ width: WIDTH, display: 'flex', justifyContent: 'center', p: 2 }}
      >
        <CircularProgress
          size={24}
          aria-label={t('annotations.regionPreview.loading')}
        />
      </Box>
    );
  }

  if (state.status === 'notFound') {
    return (
      <Typography variant="body2" sx={{ p: 1, maxWidth: WIDTH }}>
        {t('annotations.regionPreview.notFound')}
      </Typography>
    );
  }

  const { preview } = state;
  const hasSize = preview.width !== undefined && preview.height !== undefined;
  const showImage = preview.imageUrl && !imageFailed;
  const hasRegion = region.shapes.length > 0 || region.xywh !== undefined;

  return (
    <Box sx={{ width: WIDTH }}>
      {(showImage || (hasSize && hasRegion)) && (
        <Box
          sx={{
            position: 'relative',
            width: '100%',
            aspectRatio: hasSize
              ? `${preview.width} / ${preview.height}`
              : undefined,
            bgcolor: 'grey.900',
            lineHeight: 0,
          }}
        >
          {showImage && (
            <img
              src={preview.imageUrl}
              alt={t('annotations.regionPreview.alt')}
              onError={() => setImageFailed(true)}
              style={{ width: '100%', height: '100%', objectFit: 'fill' }}
            />
          )}
          {hasSize && hasRegion && (
            <RegionOverlay
              region={region}
              width={preview.width!}
              height={preview.height!}
            />
          )}
        </Box>
      )}
      {!showImage && (
        <Typography variant="caption" component="p" sx={{ px: 1, pt: 0.5 }}>
          {t(
            preview.isTimeBased
              ? 'annotations.regionPreview.noImageVideo'
              : 'annotations.regionPreview.noImage',
          )}
        </Typography>
      )}
      {timeLabel && (
        <Typography variant="caption" component="p" sx={{ px: 1, py: 0.5 }}>
          {t('annotations.regionPreview.time')} {timeLabel}
        </Typography>
      )}
    </Box>
  );
};
