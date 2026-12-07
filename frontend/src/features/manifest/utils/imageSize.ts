/**
 * Natural size of an image, read by the browser (no CORS needed). The
 * backend never downloads external images, so the form sends their size.
 * Resolves null when the image cannot be loaded in time.
 */
export function readImageSize(
  url: string,
  timeoutMs = 30_000,
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    image.onload = () => {
      clearTimeout(timer);
      resolve(
        image.naturalWidth > 0 && image.naturalHeight > 0
          ? { width: image.naturalWidth, height: image.naturalHeight }
          : null,
      );
    };
    image.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    image.src = url;
  });
}

/**
 * Size and duration of a video file, read by the browser from its metadata.
 * Resolves null when the video cannot be loaded in time.
 */
export function readVideoMetadata(
  url: string,
  timeoutMs = 30_000,
): Promise<{ width: number; height: number; duration: number } | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const done = (
      value: { width: number; height: number; duration: number } | null,
    ) => {
      clearTimeout(timer);
      video.removeAttribute('src');
      resolve(value);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    video.preload = 'metadata';
    video.onloadedmetadata = () =>
      done(
        video.videoWidth > 0 && Number.isFinite(video.duration)
          ? {
              width: video.videoWidth,
              height: video.videoHeight,
              duration: video.duration,
            }
          : null,
      );
    video.onerror = () => done(null);
    video.src = url;
  });
}
