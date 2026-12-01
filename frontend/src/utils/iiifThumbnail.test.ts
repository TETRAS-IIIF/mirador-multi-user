import { describe, expect, it } from 'vitest';
import { manifestThumbnailUrl } from './iiifThumbnail.ts';

describe('manifestThumbnailUrl', () => {
  it('reads a v3 thumbnail list', () => {
    expect(
      manifestThumbnailUrl({
        thumbnail: [{ id: 'https://f.org/h/t.webp', type: 'Image' }],
      }),
    ).toBe('https://f.org/h/t.webp');
  });

  it('reads the v2 object written by older MMU manifests', () => {
    expect(
      manifestThumbnailUrl({ thumbnail: { '@id': 'https://f.org/old.webp' } }),
    ).toBe('https://f.org/old.webp');
  });

  it('reads a plain string', () => {
    expect(manifestThumbnailUrl({ thumbnail: 'https://f.org/s.jpg' })).toBe(
      'https://f.org/s.jpg',
    );
  });

  it("falls back to the first canvas's thumbnail", () => {
    expect(
      manifestThumbnailUrl({
        thumbnail: {},
        items: [{ thumbnail: [{ id: 'https://f.org/c.jpg' }] }],
      }),
    ).toBe('https://f.org/c.jpg');
  });

  it('gives undefined when there is none', () => {
    expect(manifestThumbnailUrl({ items: [] })).toBeUndefined();
    expect(manifestThumbnailUrl(null)).toBeUndefined();
  });
});
