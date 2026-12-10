import { Media } from '../types/types.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { mediaThumbnailUrl } from '../../../utils/mediaUrls.ts';
import { webUrl } from '../../assistant/mentionCandidates.ts';
import placeholder from '../../../assets/Placeholder.svg';
import videoPlaceHolder from '../../../assets/video_placeholder.webp';
import otherPlaceHolder from '../../../assets/other_placeholder.webp';

/** The image shown for a media in lists: its preview, or a placeholder. */
export const thumbnailOf = (media: Media): string => {
  if (media.mediaTypes === MEDIA_TYPES.IMAGE) {
    return media.hash
      ? mediaThumbnailUrl(media)
      : (webUrl(media.thumbnailUrl) ?? placeholder);
  }
  if (media.mediaTypes === MEDIA_TYPES.VIDEO) {
    return media.hash
      ? mediaThumbnailUrl(media)
      : (webUrl(media.thumbnailUrl) ?? videoPlaceHolder);
  }
  return otherPlaceHolder;
};
