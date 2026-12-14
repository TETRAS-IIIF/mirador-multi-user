import sharp from 'sharp';
import {
  DEFAULT_MEDIA_MAX_INPUT_PIXELS,
  IMAGE_TOO_LARGE,
  IMAGE_UNREADABLE,
  imageProcessingException,
  isPixelLimitError,
  maxInputPixels,
  readImage,
} from './image-input';

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#08f' } })
    .png()
    .toBuffer();

describe('image-input', () => {
  const previous = process.env.MEDIA_MAX_INPUT_PIXELS;
  afterEach(() => {
    if (previous === undefined) delete process.env.MEDIA_MAX_INPUT_PIXELS;
    else process.env.MEDIA_MAX_INPUT_PIXELS = previous;
  });

  describe('maxInputPixels', () => {
    it.each([
      [undefined, DEFAULT_MEDIA_MAX_INPUT_PIXELS],
      ['', DEFAULT_MEDIA_MAX_INPUT_PIXELS],
      ['  ', DEFAULT_MEDIA_MAX_INPUT_PIXELS],
      ['abc', DEFAULT_MEDIA_MAX_INPUT_PIXELS],
      ['-5', DEFAULT_MEDIA_MAX_INPUT_PIXELS],
      ['1.5', DEFAULT_MEDIA_MAX_INPUT_PIXELS],
      ['99999999999999999999', DEFAULT_MEDIA_MAX_INPUT_PIXELS],
      ['2000000000', 2_000_000_000],
      [' 500 ', 500],
      ['0', false],
    ])('reads %p as %p', (value, expected) => {
      expect(maxInputPixels(value)).toBe(expected);
    });

    it('is well above sharp’s own default', () => {
      expect(DEFAULT_MEDIA_MAX_INPUT_PIXELS).toBeGreaterThan(16383 * 16383);
    });
  });

  describe('readImage', () => {
    it('reads an image under the limit', async () => {
      process.env.MEDIA_MAX_INPUT_PIXELS = '100';
      const { width } = await readImage(await png(10, 10)).metadata();
      expect(width).toBe(10);
    });

    it('refuses an image over the limit', async () => {
      process.env.MEDIA_MAX_INPUT_PIXELS = '99';
      const error = await readImage(await png(10, 10))
        .toBuffer()
        .catch((e) => e);
      expect(isPixelLimitError(error)).toBe(true);
    });

    it('has no limit with 0', async () => {
      process.env.MEDIA_MAX_INPUT_PIXELS = '0';
      await expect(readImage(await png(20, 20)).toBuffer()).resolves.toEqual(
        expect.any(Buffer),
      );
    });
  });

  describe('imageProcessingException', () => {
    it('gives a 422 with the size and the limit for an image over it', async () => {
      process.env.MEDIA_MAX_INPUT_PIXELS = '2000000';
      const image = await png(2000, 1500);
      const error = await readImage(image)
        .toBuffer()
        .catch((e) => e);
      const exception = await imageProcessingException(error, image);
      expect(exception.getStatus()).toBe(422);
      expect(exception.getResponse()).toEqual({
        statusCode: 422,
        error: IMAGE_TOO_LARGE,
        message:
          'The image is too large (2000 x 1500 pixels, 3 megapixels). The limit is 2 megapixels.',
      });
    });

    it('gives a 422 for a file that is not an image', async () => {
      const input = Buffer.from('not an image');
      const error = await readImage(input)
        .toBuffer()
        .catch((e) => e);
      const exception = await imageProcessingException(error, input);
      expect(exception.getStatus()).toBe(422);
      expect(exception.getResponse()).toMatchObject({
        error: IMAGE_UNREADABLE,
      });
    });
  });
});
