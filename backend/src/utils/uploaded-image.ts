/***********************************************************
 * Facts about uploaded image files: MIME type from the name, and size as
 * the IIIF Image server (Cantaloupe) reports it in `info.json`.
 *
 * Used when creating manifests and when adding image services to the
 * manifests created before (manifest-image-services script).
 **********************************************************/
import { readImage } from './image-input';
import { promises as fsp } from 'fs';

const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  avif: 'image/avif',
  bmp: 'image/bmp',
};

/**
 * Image MIME type from a file name or URL (the browser does not send one),
 * or undefined for an unknown extension.
 */
export function imageTypeFromName(value: string): string | undefined {
  const extension = value.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
  return IMAGE_TYPES[extension ?? ''];
}

const MAX_SIDE = 100_000;

/** A plausible image side, in pixels. */
export const validSize = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_SIDE;

/** Size of a BMP file, read from its header (sharp does not read BMP). */
async function bmpSize(
  absolute: string,
): Promise<{ width: number; height: number; orientation?: number }> {
  const file = await fsp.open(absolute, 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(26), 0, 26, 0);
    if (bytesRead < 26 || buffer.toString('latin1', 0, 2) !== 'BM') {
      throw new Error('Not a BMP file');
    }
    // OS/2 headers (12 bytes) store 16-bit sizes, the others 32-bit ones;
    // a negative height means rows are stored top-down.
    return buffer.readUInt32LE(14) === 12
      ? { width: buffer.readUInt16LE(18), height: buffer.readUInt16LE(20) }
      : {
          width: buffer.readInt32LE(18),
          height: Math.abs(buffer.readInt32LE(22)),
        };
  } finally {
    await file.close();
  }
}

/**
 * Size of an image file as the image server's `info.json` gives it: EXIF
 * orientation applied. Null when the size is not plausible; throws when
 * the file cannot be read.
 */
export async function imageFileSize(
  absolute: string,
): Promise<{ width: number; height: number } | null> {
  const { width, height, orientation } = /\.bmp$/i.test(absolute)
    ? await bmpSize(absolute)
    : await readImage(absolute).metadata();
  if (!validSize(width) || !validSize(height)) return null;
  // Orientations 5 to 8 turn the image by a quarter.
  return orientation >= 5
    ? { width: height, height: width }
    : { width, height };
}
