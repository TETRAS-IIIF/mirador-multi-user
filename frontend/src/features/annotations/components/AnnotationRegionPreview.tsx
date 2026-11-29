import { createElement, useEffect, useMemo, useState } from 'react';
import { Box, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Project } from '../../projects/types/types';
import {
  AnnotationRegion,
  CanvasPreview,
  formatSeconds,
  getAnnotationRegion,
  getDetailImage,
  getRegionBounds,
  resolveCanvasPreview,
} from '../regionPreview';
import { Annotation } from '../hooks/useAnnotationFilters';

const PANE = 260;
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

const shapeProps = {
  fill: FILL,
  stroke: STROKE,
  strokeWidth: 2,
  vectorEffect: 'non-scaling-stroke',
};

/** The region's shapes (or its xywh rectangle), in canvas coordinates. */
const RegionShapes = ({
  region,
  width,
  height,
}: {
  region: AnnotationRegion;
  width: number;
  height: number;
}) => {
  if (region.shapes.length > 0) {
    return (
      <>
        {region.shapes.map((shape, i) =>
          createElement(shape.tag, { key: i, ...shape.attrs, ...shapeProps }),
        )}
      </>
    );
  }
  const { xywh } = region;
  if (!xywh) return null;
  const sx = xywh.percent ? width / 100 : 1;
  const sy = xywh.percent ? height / 100 : 1;
  return (
    <rect
      x={xywh.x * sx}
      y={xywh.y * sy}
      width={xywh.w * sx}
      height={xywh.h * sy}
      {...shapeProps}
    />
  );
};

const PaneTitle = ({ children }: { children: string }) => (
  <Typography
    variant="caption"
    component="p"
    sx={{ px: 0.5, pb: 0.5, color: 'text.secondary' }}
  >
    {children}
  </Typography>
);

export const AnnotationRegionPreview = ({
  anno,
  project,
}: AnnotationRegionPreviewProps) => {
  const { t } = useTranslation();
  const region = useMemo(() => getAnnotationRegion(anno), [anno]);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [imageFailed, setImageFailed] = useState(false);
  const [detailFailed, setDetailFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    setImageFailed(false);
    setDetailFailed(false);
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
        sx={{ width: PANE, display: 'flex', justifyContent: 'center', p: 2 }}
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
      <Typography variant="body2" sx={{ p: 1, maxWidth: PANE }}>
        {t('annotations.regionPreview.notFound')}
      </Typography>
    );
  }

  const { preview } = state;
  const { width, height } = preview;
  const hasSize = width !== undefined && height !== undefined;
  const showImage = preview.imageUrl && !imageFailed;
  const bounds = hasSize ? getRegionBounds(region, width, height) : undefined;
  const detail =
    bounds && !detailFailed ? getDetailImage(preview, bounds) : undefined;

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        {(showImage || bounds) && (
          <Box sx={{ width: PANE }}>
            {detail && (
              <PaneTitle>{t('annotations.regionPreview.canvas')}</PaneTitle>
            )}
            <Box
              sx={{
                position: 'relative',
                width: '100%',
                aspectRatio: hasSize ? `${width} / ${height}` : undefined,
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
              {bounds && (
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
                  <RegionShapes
                    region={region}
                    width={width!}
                    height={height!}
                  />
                </svg>
              )}
            </Box>
          </Box>
        )}

        {detail && bounds && (
          <Box sx={{ width: PANE }}>
            <PaneTitle>{t('annotations.regionPreview.region')}</PaneTitle>
            <Box sx={{ width: PANE, height: PANE, bgcolor: 'grey.900' }}>
              <svg
                data-testid="region-detail"
                viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
                preserveAspectRatio="xMidYMid meet"
                style={{ width: '100%', height: '100%', display: 'block' }}
              >
                <image
                  href={detail.href}
                  x={detail.x}
                  y={detail.y}
                  width={detail.w}
                  height={detail.h}
                  preserveAspectRatio="none"
                  onError={() => setDetailFailed(true)}
                />
                <RegionShapes region={region} width={width!} height={height!} />
              </svg>
            </Box>
          </Box>
        )}
      </Box>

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
