import {
  getPeerTubeThumbnailUrl,
  getPeerTubeVideoID,
  getYoutubeJson,
  isPeerTubeVideo,
  isRawVideo,
  isYouTubeVideo,
} from '../../media/utils/utils';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import type { MediaField } from '../component/ManifestCreationForm';

/** Finds the type and thumbnail of a media from its URL. */
export async function detectMedia(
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
    // Anything else is taken as an image.
    return { ...next, thumbnailUrl: mediaURL, type: MEDIA_TYPES.IMAGE };
  } catch (error) {
    console.error('Failed to fetch media details: %s', error);
    return next;
  }
}
