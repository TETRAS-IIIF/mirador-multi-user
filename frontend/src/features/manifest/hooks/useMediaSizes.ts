import { Dispatch, SetStateAction, useEffect, useRef, useState } from 'react';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { isRawVideo } from '../../media/utils/utils';
import type {
  IIIFCanvases,
  MediaField,
} from '../component/ManifestCreationForm';
import { readImageSize, readVideoMetadata } from '../utils/imageSize.ts';

const needsImageSize = (m: MediaField) =>
  m.type === MEDIA_TYPES.IMAGE && !!m.value && !(m.width && m.height);

const needsVideoMetadata = (m: MediaField) =>
  m.type === MEDIA_TYPES.VIDEO &&
  !!m.value &&
  isRawVideo(m.value) &&
  !(m.width && m.height && m.duration);

/**
 * Reads, in the browser, the size of every image and the size and duration
 * of every video file of the canvases, and stores them in the canvases: the
 * backend never downloads external media, so the form sends them. Returns
 * how many reads are still running.
 */
export const useMediaSizes = (
  canvases: IIIFCanvases[],
  setCanvases: Dispatch<SetStateAction<IIIFCanvases[]>>,
) => {
  const requested = useRef(new Set<string>());
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const media = canvases.flatMap((canvas) => canvas.media);
    for (const m of media) {
      const image = needsImageSize(m);
      const video = !image && needsVideoMetadata(m);
      if (!image && !video) continue;
      const key = `${m.type}:${m.value}`;
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      const url = m.value;
      const type = m.type;
      setPending((n) => n + 1);
      const read: Promise<Partial<MediaField> | null> = image
        ? readImageSize(url)
        : readVideoMetadata(url);
      void read.then((size) => {
        setPending((n) => n - 1);
        if (!size) return;
        setCanvases((prev) =>
          prev.map((canvas) => ({
            ...canvas,
            media: canvas.media.map((item) =>
              item.value === url &&
              item.type === type &&
              (image ? needsImageSize(item) : needsVideoMetadata(item))
                ? { ...item, ...size }
                : item,
            ),
          })),
        );
      });
    }
  }, [canvases, setCanvases]);

  return pending;
};
