import { describe, expect, it } from 'vitest';
import { isIiifManifest, manifestLabel } from './iiifManifest';

const v2 = {
  '@context': 'http://iiif.io/api/presentation/2/context.json',
  '@id': 'https://example.org/iiif/book/manifest',
  '@type': 'sc:Manifest',
  label: 'Book of hours',
};
const v3 = {
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: 'https://example.org/iiif/book/manifest',
  type: 'Manifest',
  label: { en: ['Codex Xolotl'] },
};

describe('isIiifManifest', () => {
  it('accepts IIIF Presentation 2 and 3 manifests', () => {
    expect(isIiifManifest(v2)).toBe(true);
    expect(isIiifManifest(v3)).toBe(true);
  });

  it('refuses collections, other JSON and mixed-up versions', () => {
    expect(isIiifManifest({ ...v3, type: 'Collection' })).toBe(false);
    expect(isIiifManifest({ ...v2, '@type': 'sc:Collection' })).toBe(false);
    expect(isIiifManifest({ id: 'x', type: 'Manifest' })).toBe(false);
    // A v2 type with a v3 id only, and the reverse.
    expect(
      isIiifManifest({ '@context': 'c', id: 'x', '@type': 'sc:Manifest' }),
    ).toBe(false);
    expect(
      isIiifManifest({ '@context': 'c', '@id': 'x', type: 'Manifest' }),
    ).toBe(false);
    expect(isIiifManifest(null)).toBe(false);
    expect(isIiifManifest('manifest')).toBe(false);
  });
});

describe('manifestLabel', () => {
  it('reads v3 language maps: English, then "none", then any language', () => {
    expect(manifestLabel(v3)).toBe('Codex Xolotl');
    expect(manifestLabel({ label: { none: ['Mapa Quinatzin'] } })).toBe(
      'Mapa Quinatzin',
    );
    expect(manifestLabel({ label: { fr: ['Carte de Tlotzin'] } })).toBe(
      'Carte de Tlotzin',
    );
  });

  it('reads v2 labels: a string, an @value, or a list of them', () => {
    expect(manifestLabel(v2)).toBe('Book of hours');
    expect(
      manifestLabel({ label: { '@value': 'Tira', '@language': 'es' } }),
    ).toBe('Tira');
    expect(
      manifestLabel({ label: [{ '@value': '' }, { '@value': 'Second' }] }),
    ).toBe('Second');
  });

  it('is undefined without a usable label', () => {
    expect(manifestLabel({})).toBeUndefined();
    expect(manifestLabel({ label: { en: [''] } })).toBeUndefined();
    expect(manifestLabel({ label: 42 })).toBeUndefined();
  });
});
