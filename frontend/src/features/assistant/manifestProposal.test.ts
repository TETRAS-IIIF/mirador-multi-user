import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasCreationContent,
  hasStashedManifestProposal,
  type ManifestDiff,
  stashManifestProposal,
  takeManifestProposal,
  toCreationProposal,
  toEditSuggestions,
} from './manifestProposal.ts';
import { MEDIA_TYPES } from '../../utils/mmu_types.ts';

const FILES = 'http://localhost:9000';
const diff: ManifestDiff = {
  type: 'manifest_diff',
  manifestId: '7',
  mmuManifestId: 7,
  fields: [
    { field: 'label', current: 'Codex', suggested: 'Codex Xolotl' },
    { field: 'summary', current: '', suggested: 'A pictorial history' },
    { field: 'metadata.Date', current: null, suggested: 'c. 1540' },
  ],
  canvases: [],
  newCanvases: [
    {
      label: 'f. 1',
      layers: [
        {
          mediaId: 1,
          label: 'Visible',
          url: `${FILES}/h1/vis.jpg`,
          thumbnailUrl: `${FILES}/h1/thumbnail.webp`,
          mediaType: 'image',
        },
        {
          mediaId: 2,
          label: null,
          url: `${FILES}/h2/ir.jpg`,
          thumbnailUrl: null,
          mediaType: 'image',
        },
      ],
    },
  ],
  thumbnail: { mediaId: 1, url: `${FILES}/h1/thumbnail.webp` },
};

/**
 * In-memory localStorage: Node 25+ has its own global localStorage, which
 * hides the test environment's and is undefined without a storage file.
 */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

describe('manifestProposal', () => {
  beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('turns a diff into creation form values', () => {
    const proposal = toCreationProposal(diff, 42);
    expect(proposal).toMatchObject({
      key: 42,
      title: 'Codex Xolotl',
      thumbnail: `${FILES}/h1/thumbnail.webp`,
    });
    expect(proposal.canvases).toEqual([
      {
        label: 'f. 1',
        fromAssistant: true,
        media: [
          {
            title: 'media-1-1',
            value: `${FILES}/h1/vis.jpg`,
            type: MEDIA_TYPES.IMAGE,
            thumbnailUrl: `${FILES}/h1/thumbnail.webp`,
            label: 'Visible',
          },
          {
            title: 'media-1-2',
            value: `${FILES}/h2/ir.jpg`,
            type: MEDIA_TYPES.IMAGE,
            // No thumbnail: the image itself is the preview.
            thumbnailUrl: `${FILES}/h2/ir.jpg`,
            label: undefined,
          },
        ],
      },
    ]);
    expect(hasCreationContent(diff)).toBe(true);
  });

  it('accepts diffs from an older assistant (no new canvases)', () => {
    const old = {
      type: 'manifest_diff',
      manifestId: null,
      fields: [{ field: 'summary', current: '', suggested: 'x' }],
      canvases: [],
    } as ManifestDiff;
    expect(toCreationProposal(old).canvases).toEqual([]);
    expect(hasCreationContent(old)).toBe(false);
  });

  it('turns a diff into edit suggestions', () => {
    expect(toEditSuggestions(diff, 1)).toEqual({
      key: 1,
      title: 'Codex Xolotl',
      description: 'A pictorial history',
      metadata: [{ label: 'Date', value: 'c. 1540' }],
    });
  });

  it('hands a proposal over once, while fresh', () => {
    stashManifestProposal(diff, 1000);
    expect(hasStashedManifestProposal(1000 + 60_000)).toBe(true);
    expect(takeManifestProposal(1000 + 60_000)).toEqual(diff);
    // Read once.
    expect(takeManifestProposal(1000 + 60_000)).toBeNull();
  });

  it('drops a stale or broken proposal', () => {
    stashManifestProposal(diff, 1000);
    expect(hasStashedManifestProposal(1000 + 6 * 60_000)).toBe(false);
    expect(takeManifestProposal(1000 + 6 * 60_000)).toBeNull();
    localStorage.setItem('mmu.assistant.manifestProposal', '{oops');
    expect(takeManifestProposal()).toBeNull();
  });
});
