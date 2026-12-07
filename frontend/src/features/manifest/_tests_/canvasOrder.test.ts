import { describe, expect, it } from 'vitest';
import { moveCanvas, newCanvas, withCanvasIds } from '../utils/canvasLayers.ts';
import {
  labelFromFileName,
  MEDIA_DRAG_TYPE,
  readDraggedMedia,
} from '../utils/mediaToCanvas.ts';
import type { IIIFCanvases } from '../component/ManifestCreationForm.tsx';

const named = (...labels: string[]): IIIFCanvases[] =>
  labels.map((label) => ({ label, media: [] }));

describe('canvas order helpers', () => {
  it('moves a canvas and ignores moves out of range', () => {
    const canvases = named('a', 'b', 'c');
    expect(moveCanvas(canvases, 0, 2).map((c) => c.label)).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(moveCanvas(canvases, 2, 0).map((c) => c.label)).toEqual([
      'c',
      'a',
      'b',
    ]);
    expect(moveCanvas(canvases, 0, -1)).toBe(canvases);
    expect(moveCanvas(canvases, 2, 3)).toBe(canvases);
  });

  it('gives new canvases unique ids and keeps existing ones', () => {
    const two = newCanvas(newCanvas([]));
    expect(two[0].id).toBeTruthy();
    expect(two[0].id).not.toBe(two[1].id);
    expect(withCanvasIds(two)).toBe(two);
    const mixed = withCanvasIds([...two, ...named('x')]);
    expect(mixed.slice(0, 2)).toEqual(two);
    expect(new Set(mixed.map((c) => c.id)).size).toBe(3);
  });
});

describe('media to canvas helpers', () => {
  it('makes a label from a file name', () => {
    expect(labelFromFileName('p01.jpg')).toBe('p01');
    expect(labelFromFileName('folder/Folio 2r.tiff')).toBe('Folio 2r');
    expect(labelFromFileName('map.final.png')).toBe('map.final');
    expect(labelFromFileName('README')).toBe('README');
    expect(labelFromFileName('.hidden')).toBe('.hidden');
  });

  it('reads a media dragged from the panel, or a dragged link', () => {
    const transfer = (data: Record<string, string>) =>
      ({
        types: Object.keys(data),
        getData: (type: string) => data[type] ?? '',
      }) as unknown as DataTransfer;
    expect(
      readDraggedMedia(
        transfer({
          [MEDIA_DRAG_TYPE]: JSON.stringify({
            title: 'a.jpg',
            url: 'http://x/a.jpg',
          }),
        }),
      ),
    ).toEqual({ title: 'a.jpg', url: 'http://x/a.jpg' });
    expect(
      readDraggedMedia(
        transfer({ 'text/uri-list': '# comment\nhttps://x/b.png\n' }),
      ),
    ).toEqual({ title: 'b', url: 'https://x/b.png' });
    expect(
      readDraggedMedia(transfer({ 'text/uri-list': 'javascript:1' })),
    ).toBeNull();
    expect(readDraggedMedia(null)).toBeNull();
  });
});
