import storage from '../../../utils/storage.ts';
import type { MediaField } from '../component/ManifestCreationForm';
import type { ResolvedCanvasMedia } from '../utils/manifestCanvases.ts';

/**
 * Type, size and painting body of media to put on canvases of a stored
 * manifest, found by MMU as when a manifest is created. Nothing is saved.
 */
export const resolveCanvasMedia = async (
  manifestId: number,
  media: MediaField[],
): Promise<ResolvedCanvasMedia[]> => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-manifest-group/manifest/${manifestId}/canvas-media`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${storage.getToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        media: media.map(({ value, label, width, height, duration }) => ({
          value,
          label,
          width,
          height,
          duration,
        })),
      }),
    },
  );
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(
      typeof detail?.message === 'string'
        ? detail.message
        : `Media check failed (${response.status})`,
    );
  }
  return response.json();
};
