/***********************************************************
 * Reading images with sharp: one pixel limit for every image read from an
 * upload or a fetched URL, and the HTTP error returned when sharp refuses
 * one.
 *
 * sharp refuses to decode an image of more than about 268 million pixels
 * (16383 x 16383) by default, a guard against decompression bombs (a small
 * file that decodes into a huge bitmap). Scans of manuscripts and artworks
 * are often larger, so MMU raises it to MEDIA_MAX_INPUT_PIXELS.
 **********************************************************/
import { UnprocessableEntityException } from '@nestjs/common';
import sharp from 'sharp';

/**
 * Default pixel limit: one billion pixels, e.g. 40000 x 25000. About four
 * times sharp's own default, enough for large scans; a decoded image of that
 * size stays within a few GB of memory.
 */
export const DEFAULT_MEDIA_MAX_INPUT_PIXELS = 1_000_000_000;

/** Error code of an image over the pixel limit (body `error`). */
export const IMAGE_TOO_LARGE = 'IMAGE_TOO_LARGE';
/** Error code of a file that cannot be read as an image (body `error`). */
export const IMAGE_UNREADABLE = 'IMAGE_UNREADABLE';

/**
 * Pixel limit from MEDIA_MAX_INPUT_PIXELS: a positive integer; `0` turns the
 * limit off (sharp's `false`); unset, empty or invalid gives the default.
 */
export function maxInputPixels(
  value: string | undefined = process.env.MEDIA_MAX_INPUT_PIXELS,
): number | false {
  const raw = (value ?? '').trim();
  if (raw === '') return DEFAULT_MEDIA_MAX_INPUT_PIXELS;
  if (!/^\d+$/.test(raw)) return DEFAULT_MEDIA_MAX_INPUT_PIXELS;
  const n = Number(raw);
  if (n === 0) return false;
  return Number.isSafeInteger(n) ? n : DEFAULT_MEDIA_MAX_INPUT_PIXELS;
}

/** sharp on an image file or buffer, with MMU's pixel limit. */
export function readImage(input: string | Buffer): sharp.Sharp {
  return sharp(input, { limitInputPixels: maxInputPixels() });
}

/** Whether sharp refused the image because of the pixel limit. */
export function isPixelLimitError(error: unknown): boolean {
  return /exceeds pixel limit/i.test((error as Error)?.message ?? '');
}

const megapixels = (n: number) =>
  `${Math.round(n / 1_000_000).toLocaleString('en-US')} megapixels`;

/**
 * The 422 to return when sharp could not process an uploaded image: over
 * the pixel limit (with the image's size when its header can be read), or
 * not a readable image. Call it before the file is removed.
 */
export async function imageProcessingException(
  error: unknown,
  input?: string | Buffer,
): Promise<UnprocessableEntityException> {
  if (!isPixelLimitError(error)) {
    return new UnprocessableEntityException({
      statusCode: 422,
      error: IMAGE_UNREADABLE,
      message: 'The file could not be read as an image.',
    });
  }
  const limit = maxInputPixels();
  let size = '';
  if (input !== undefined) {
    try {
      // Reads the header only: cheap even for a huge image.
      const { width, height } = await sharp(input, {
        limitInputPixels: false,
      }).metadata();
      if (width && height) {
        size = ` (${width} x ${height} pixels, ${megapixels(width * height)})`;
      }
    } catch {
      // The size is only a hint.
    }
  }
  return new UnprocessableEntityException({
    statusCode: 422,
    error: IMAGE_TOO_LARGE,
    message:
      `The image is too large${size}. ` +
      `The limit is ${megapixels(limit || 0)}.`,
  });
}
