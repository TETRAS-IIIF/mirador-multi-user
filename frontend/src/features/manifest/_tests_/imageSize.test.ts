import { afterEach, describe, expect, it, vi } from 'vitest';
import { readImageSize } from '../utils/imageSize.ts';

class FakeImage {
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(url: string) {
    setTimeout(() => {
      if (url.includes('broken')) return this.onerror?.();
      this.naturalWidth = 7200;
      this.naturalHeight = 5400;
      this.onload?.();
    });
  }
}

describe('readImageSize', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the natural size in the browser', async () => {
    vi.stubGlobal('Image', FakeImage);
    expect(await readImageSize('http://files/vis.jpg')).toEqual({
      width: 7200,
      height: 5400,
    });
  });

  it('gives null when the image does not load', async () => {
    vi.stubGlobal('Image', FakeImage);
    expect(await readImageSize('http://files/broken.jpg')).toBeNull();
  });
});
