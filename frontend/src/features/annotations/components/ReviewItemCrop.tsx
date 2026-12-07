import { useEffect, useMemo, useState } from 'react';
import { Box, Skeleton, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  type AnnotationRegion,
  type CanvasPreview,
  getAnnotationRegion,
  getDetailImage,
  getRegionBounds,
} from '../regionPreview';
import { RegionShapes } from './AnnotationRegionPreview';

/** Size of the crop, in CSS pixels. */
export const CROP_SIZE = 168;

/** Finds the picture of the canvas an annotation points at. */
export type PreviewResolver = (
  region: AnnotationRegion,
) => Promise<CanvasPreview | null>;

/**
 * The annotated region of an item of the review queue, cut out of its
 * canvas image (a crop asked to the IIIF image service when there is one),
 * with the region's outline on top.
 */
export function ReviewItemCrop({
  content,
  resolve,
}: {
  content: Record<string, unknown>;
  resolve: PreviewResolver;
}) {
  const { t } = useTranslation();
  const region = useMemo(() => getAnnotationRegion(content), [content]);
  const [preview, setPreview] = useState<CanvasPreview | null | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPreview(undefined);
    setFailed(false);
    resolve(region)
      .then((found) => !cancelled && setPreview(found))
      .catch(() => !cancelled && setPreview(null));
    return () => {
      cancelled = true;
    };
  }, [region, resolve]);

  const frame = {
    width: CROP_SIZE,
    height: CROP_SIZE,
    flexShrink: 0,
    bgcolor: 'grey.900',
    borderRadius: 1,
    overflow: 'hidden',
  };

  if (preview === undefined) {
    return (
      <Skeleton
        variant="rectangular"
        width={CROP_SIZE}
        height={CROP_SIZE}
        sx={{ flexShrink: 0, borderRadius: 1 }}
      />
    );
  }
  const { width, height } = preview ?? {};
  const bounds =
    width && height ? getRegionBounds(region, width, height) : undefined;
  // No region: the whole canvas.
  const box =
    bounds ??
    (width && height ? { x: 0, y: 0, w: width, h: height } : undefined);
  const image =
    preview && box && !failed ? getDetailImage(preview, box) : undefined;

  if (!preview || !box || !image) {
    return (
      <Box
        sx={{
          ...frame,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          p: 1,
          boxSizing: 'border-box',
        }}
        data-testid="review-crop-missing"
      >
        <Typography variant="caption" sx={{ color: 'grey.300' }}>
          {t('reviewQueue.noPreview')}
        </Typography>
      </Box>
    );
  }
  return (
    <Box sx={frame}>
      <svg
        data-testid="review-crop"
        role="img"
        aria-label={t('reviewQueue.cropAlt')}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        <image
          href={image.href}
          x={image.x}
          y={image.y}
          width={image.w}
          height={image.h}
          preserveAspectRatio="none"
          onError={() => setFailed(true)}
        />
        {bounds && (
          <RegionShapes region={region} width={width!} height={height!} />
        )}
      </svg>
    </Box>
  );
}
