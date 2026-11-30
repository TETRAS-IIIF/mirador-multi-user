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
