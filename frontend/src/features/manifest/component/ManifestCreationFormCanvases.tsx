import { Dispatch, SetStateAction, useEffect, useRef } from 'react';
import Grid from '@mui/material/Grid';
import Button from '@mui/material/Button';
import {
  getPeerTubeThumbnailUrl,
  getPeerTubeVideoID,
  getYoutubeJson,
  isPeerTubeVideo,
  isRawVideo,
  isYouTubeVideo,
} from '../../media/utils/utils';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { ManifestCreationFormCanvas } from './ManifestCreationFormCanvas';
import { IIIFCanvases, MediaField } from './ManifestCreationForm';
import {
  addLayer,
  makeDefaultLayer,
  moveLayer,
  newCanvas,
  removeCanvas,
  removeLayer,
  setCanvasLabel,
  setMedia,
} from '../utils/canvasLayers.ts';
import { readImageSize } from '../utils/imageSize.ts';

interface ManifestCreationFormCanvasesProps {
  canvases: IIIFCanvases[];
  t: {
    (key: string): string;
    (key: string, options?: Record<string, number>): string;
  };
  setCanvases: Dispatch<SetStateAction<IIIFCanvases[]>>;
}

/** Finds the type and thumbnail of a media from its URL. */
async function detectMedia(
  media: MediaField,
  mediaURL: string,
): Promise<MediaField> {
  const next: MediaField = {
    ...media,
    value: mediaURL,
    duration: undefined,
    height: undefined,
    width: undefined,
  };
  if (!mediaURL) return next;
  try {
    //TODO : refacto order of checks to optimize and handle the case where the url doesn't contain any of these case.
    if (isRawVideo(mediaURL)) {
      return { ...next, thumbnailUrl: undefined, type: MEDIA_TYPES.VIDEO };
    }
    if (isYouTubeVideo(mediaURL)) {
      const youtubeJson = await getYoutubeJson(mediaURL);
      return {
        ...next,
        thumbnailUrl: youtubeJson?.thumbnail_url ?? undefined,
        type: MEDIA_TYPES.VIDEO,
      };
    }
    if (await isPeerTubeVideo(mediaURL)) {
      const videoId = getPeerTubeVideoID(mediaURL);
      if (videoId) {
        return {
          ...next,
          thumbnailUrl: await getPeerTubeThumbnailUrl(mediaURL, videoId),
          type: MEDIA_TYPES.VIDEO,
        };
      }
      return next;
    }
    // Set as image if not YouTube or PeerTube video or video classic file format
    return { ...next, thumbnailUrl: mediaURL, type: MEDIA_TYPES.IMAGE };
  } catch (error) {
    console.error('Failed to fetch media details:', error);
    return next;
  }
}

export const ManifestCreationFormCanvases = ({
  canvases,
  t,
  setCanvases,
}: ManifestCreationFormCanvasesProps) => {
  // Image sizes are read here, in the browser, and sent with the form.
  const sizeRequested = useRef(new Set<string>());
  useEffect(() => {
    const missing = canvases
      .flatMap((canvas) => canvas.media)
      .filter(
        (m) =>
          m.type === MEDIA_TYPES.IMAGE &&
          m.value &&
          !(m.width && m.height) &&
          !sizeRequested.current.has(m.value),
      );
    for (const media of missing) {
      const url = media.value;
      sizeRequested.current.add(url);
      readImageSize(url).then((size) => {
        if (!size) return;
        setCanvases((prev) =>
          prev.map((canvas) => ({
            ...canvas,
            media: canvas.media.map((m) =>
              m.value === url &&
              m.type === MEDIA_TYPES.IMAGE &&
              !(m.width && m.height)
                ? { ...m, ...size }
                : m,
            ),
          })),
        );
      });
    }
  }, [canvases, setCanvases]);

  const handleMediaURLChange = async (
    canvasIndex: number,
    mediaIndex: number,
    mediaURL: string,
  ) => {
    const current = canvases[canvasIndex]?.media[mediaIndex];
    if (!current) return;
    // Show the new URL at once, then the detected type when known.
    setCanvases((prev) =>
      setMedia(prev, canvasIndex, mediaIndex, {
        ...current,
        value: mediaURL,
      }),
    );
    const detected = await detectMedia(current, mediaURL);
    setCanvases((prev) =>
      // Ignore a late answer for a URL the user has changed since.
      prev[canvasIndex]?.media[mediaIndex]?.value === mediaURL
        ? setMedia(prev, canvasIndex, mediaIndex, detected)
        : prev,
    );
  };

  return (
    <>
      {canvases.map((canvas, canvasIndex) => (
        <ManifestCreationFormCanvas
          key={canvasIndex}
          canvas={canvas}
          canvasIndex={canvasIndex}
          t={t}
          setMedia={(media, mediaIndex) =>
            setCanvases((prev) =>
              setMedia(prev, canvasIndex, mediaIndex, media),
            )
          }
          handleMediaURLChange={handleMediaURLChange}
          handleRemoveCanvas={(index) =>
            setCanvases((prev) => removeCanvas(prev, index))
          }
          onLabelChange={(label) =>
            setCanvases((prev) => setCanvasLabel(prev, canvasIndex, label))
          }
          onAddLayer={() => setCanvases((prev) => addLayer(prev, canvasIndex))}
          onRemoveLayer={(mediaIndex) =>
            setCanvases((prev) => removeLayer(prev, canvasIndex, mediaIndex))
          }
          onMoveLayer={(from, to) =>
            setCanvases((prev) => moveLayer(prev, canvasIndex, from, to))
          }
          onMakeDefault={(mediaIndex) =>
            setCanvases((prev) =>
              makeDefaultLayer(prev, canvasIndex, mediaIndex),
            )
          }
        />
      ))}
      <Grid>
        <Button
          variant="contained"
          color="primary"
          onClick={() => setCanvases((prev) => newCanvas(prev))}
        >
          {t('addNewCanvas')}
        </Button>
      </Grid>
    </>
  );
};
