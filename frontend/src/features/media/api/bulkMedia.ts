import storage from '../../../utils/storage.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';

/** Error of one media in a bulk action: the HTTP status, if any. */
export class MediaActionError extends Error {
  constructor(public readonly status: number) {
    super(`Media action failed with status ${status}`);
    this.name = 'MediaActionError';
  }
}

const send = async (path: string, method: string, body?: unknown) => {
  const response = await fetch(`${import.meta.env.VITE_BACKEND_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${storage.getToken()}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new MediaActionError(response.status);
  return response;
};

/** Replaces the tags of a media. */
export const setMediaTags = (mediaId: number, tags: string[]) =>
  send('/link-media-group/media', 'PATCH', { id: mediaId, tags });

/** Gives a group access to a media, with the rights chosen. */
export const shareMediaWithGroup = (
  mediaId: number,
  userGroupId: number,
  rights: ITEM_RIGHTS,
) =>
  send('/link-media-group/media/add', 'POST', {
    mediasId: [mediaId],
    userGroupId,
    rights,
  });

/**
 * Deletes a media for everyone (admin of the media only). It goes to the
 * trash: `restoreMedia` brings it back until the server purges it.
 */
export const deleteMedia = (mediaId: number) =>
  send(`/link-media-group/media/${mediaId}`, 'DELETE');

/** Undoes `deleteMedia` (same rights). */
export const restoreMedia = (mediaId: number) =>
  send(`/link-media-group/media/${mediaId}/restore`, 'POST');
