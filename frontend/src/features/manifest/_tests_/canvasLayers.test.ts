import { describe, expect, it } from 'vitest';
import {
  addLayer,
  canAddLayer,
  makeDefaultLayer,
  moveLayer,
  newCanvas,
  removeCanvas,
  removeLayer,
  setCanvasLabel,
} from '../utils/canvasLayers.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import type { IIIFCanvases } from '../component/ManifestCreationForm.tsx';

const canvas = (...values: string[]): IIIFCanvases => ({
  media: values.map((value) => ({
    title: value,
    value,
    type: MEDIA_TYPES.IMAGE,
  })),
});
const values = (c: IIIFCanvases) => c.media.map((m) => m.value);

describe('canvasLayers', () => {
  it('adds an empty canvas', () => {
    const canvases = newCanvas([canvas('a')]);
    expect(canvases).toHaveLength(2);
    expect(canvases[1].media).toEqual([
      { title: 'media-2', value: '', type: undefined },
    ]);
  });

  it('adds, moves and removes layers without mutating', () => {
    const start = [canvas('vis', 'ir')];
    const added = addLayer(start, 0);
    expect(added[0].media).toHaveLength(3);
    expect(start[0].media).toHaveLength(2);

    const moved = moveLayer([canvas('vis', 'ir', 'uv')], 0, 2, 1);
    expect(values(moved[0])).toEqual(['vis', 'uv', 'ir']);

    const removed = removeLayer([canvas('vis', 'ir')], 0, 0);
    expect(values(removed[0])).toEqual(['ir']);
  });

  it('keeps the last layer of a canvas', () => {
    const canvases = [canvas('only')];
    expect(removeLayer(canvases, 0, 0)).toEqual(canvases);
  });

  it('makes a layer the default by moving it first', () => {
    const canvases = makeDefaultLayer([canvas('vis', 'ir', 'uv')], 0, 2);
    expect(values(canvases[0])).toEqual(['uv', 'vis', 'ir']);
  });

  it('ignores moves out of range', () => {
    const canvases = [canvas('vis', 'ir')];
    expect(moveLayer(canvases, 0, 0, -1)).toEqual(canvases);
    expect(moveLayer(canvases, 0, 1, 2)).toEqual(canvases);
  });

  it('labels and removes canvases', () => {
    const labelled = setCanvasLabel([canvas('a'), canvas('b')], 1, 'f. 2');
    expect(labelled[1].label).toBe('f. 2');
    expect(removeCanvas(labelled, 0)).toEqual([labelled[1]]);
  });

  it('allows layers on images only', () => {
    expect(canAddLayer(canvas('a'))).toBe(true);
    expect(
      canAddLayer({
        media: [{ title: 'v', value: 'v.mp4', type: MEDIA_TYPES.VIDEO }],
      }),
    ).toBe(false);
  });
});
