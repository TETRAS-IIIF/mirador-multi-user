import { describe, expect, it, vi } from 'vitest';
import {
  canvasesFromManifest,
  canvasesMissingMedia,
  manifestWithCanvases,
  removedCanvases,
  type ResolveMedia,
} from '../utils/manifestCanvases.ts';
import { moveCanvas } from '../utils/canvasLayers.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';

const BASE = 'http://caddy/abc/Codex.json';

/** A canvas as MMU's creation pipe writes it, plus extra fields. */
const imageCanvas = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `${BASE}/canvas/${n}`,
  type: 'Canvas',
  width: 400,
  height: 300,
  label: { en: [`p${n}`], fr: [`page ${n}`] },
  items: [
    {
      id: `${BASE}/canvas/${n}/annotation-page/1`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${BASE}/canvas/${n}/annotation/1`,
          type: 'Annotation',
          motivation: 'painting',
          target: `${BASE}/canvas/${n}`,
          body: {
            id: `http://caddy/h${n}/p${n}.jpg`,
            type: 'Image',
            format: 'image/jpeg',
            width: 400,
            height: 300,
            service: [
              {
                id: `http://iiif/iiif/3/h${n}~p${n}.jpg`,
                type: 'ImageService3',
              },
            ],
          },
        },
      ],
    },
  ],
  annotations: [
    { id: `${BASE}/canvas/${n}/annotationPage`, type: 'AnnotationPage' },
  ],
  ...extra,
});

const videoCanvas = {
  id: `${BASE}/canvas/3`,
  type: 'Canvas',
  width: 2667,
  height: 1500,
  duration: 212,
  label: { en: ['A talk'] },
  items: [
    {
      id: `${BASE}/canvas/3/annotation-page/1`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${BASE}/canvas/3/annotation/1`,
          type: 'Annotation',
          motivation: 'painting',
          target: `${BASE}/canvas/3`,
          body: {
            id: 'https://www.youtube.com/watch?v=abc',
            type: 'Video',
            format: 'video/mp4',
            width: 2667,
            height: 1500,
            duration: 212,
          },
        },
      ],
    },
  ],
};

const layersCanvas = {
  ...imageCanvas(4),
  items: [
    {
      id: `${BASE}/canvas/4/annotation-page/1`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${BASE}/canvas/4/annotation/1`,
          type: 'Annotation',
          motivation: 'painting',
          target: `${BASE}/canvas/4`,
          body: {
            type: 'Choice',
            items: [
              {
                id: 'http://caddy/h/vis.jpg',
                type: 'Image',
                label: { en: ['Visible'] },
              },
              {
                id: 'http://caddy/h/ir.jpg',
                type: 'Image',
                label: { en: ['Infrared'] },
              },
            ],
          },
        },
      ],
    },
  ],
};

const manifest = () => ({
  '@context': 'https://iiif.io/api/presentation/3/context.json',
  id: `${BASE}/`,
  type: 'Manifest',
  label: { en: ['Codex'] },
  thumbnail: [{ id: 'http://caddy/h1/p1.jpg', type: 'Image' }],
  'x-custom': { kept: true },
  items: [
    imageCanvas(1, { rights: 'http://rightsstatements.org/vocab/InC/1.0/' }),
    imageCanvas(2),
    videoCanvas,
    layersCanvas,
  ],
});

const noResolve: ResolveMedia = async () => {
  throw new Error('nothing to resolve');
};

describe('manifest canvases (canvas editor model)', () => {
  it('reads image, video and layered canvases', () => {
    const { canvases } = canvasesFromManifest(manifest());
    expect(canvases.map((c) => c.label)).toEqual(['p1', 'p2', 'A talk', 'p4']);
    expect(canvases[0].media).toEqual([
      expect.objectContaining({
        value: 'http://caddy/h1/p1.jpg',
        type: MEDIA_TYPES.IMAGE,
        width: 400,
        height: 300,
      }),
    ]);
    expect(canvases[2].media[0]).toMatchObject({
      value: 'https://www.youtube.com/watch?v=abc',
      type: MEDIA_TYPES.VIDEO,
      duration: 212,
    });
    expect(canvases[3].media.map((m) => [m.value, m.label])).toEqual([
      ['http://caddy/h/vis.jpg', 'Visible'],
      ['http://caddy/h/ir.jpg', 'Infrared'],
    ]);
  });

  it('round-trips unchanged canvases exactly: ids, unknown fields, annotations links', async () => {
    const stored = manifest();
    const model = canvasesFromManifest(stored);
    const saved = await manifestWithCanvases(
      stored,
      model,
      model.canvases,
      noResolve,
    );
    expect(saved).toEqual(stored);
  });

  it('reorders canvases and keeps each canvas id with its canvas', async () => {
    const stored = manifest();
    const model = canvasesFromManifest(stored);
    const reordered = moveCanvas(model.canvases, 1, 0);
    const saved = await manifestWithCanvases(
      stored,
      model,
      reordered,
      noResolve,
    );
    expect(saved.items.map((c: { id: string }) => c.id)).toEqual([
      `${BASE}/canvas/2`,
      `${BASE}/canvas/1`,
      `${BASE}/canvas/3`,
      `${BASE}/canvas/4`,
    ]);
    expect(saved.items[1]).toEqual(stored.items[0]);
    expect(saved['x-custom']).toEqual({ kept: true });
  });

  it('relabels in the same language and keeps the other languages', async () => {
    const stored = manifest();
    const model = canvasesFromManifest(stored);
    const edited = model.canvases.map((c, i) =>
      i === 0 ? { ...c, label: 'Folio 1' } : c,
    );
    const saved = await manifestWithCanvases(stored, model, edited, noResolve);
    expect(saved.items[0].label).toEqual({ en: ['Folio 1'], fr: ['page 1'] });
    expect(saved.items[0].rights).toBe(
      'http://rightsstatements.org/vocab/InC/1.0/',
    );
  });

  it('lists removed canvases with their id, never one still used', () => {
    const model = canvasesFromManifest(manifest());
    const kept = model.canvases.filter((_, i) => i !== 1);
    expect(removedCanvases(model, kept)).toEqual([
      { id: `${BASE}/canvas/2`, label: 'p2' },
    ]);
    expect(removedCanvases(model, model.canvases)).toEqual([]);
  });

  it('gives a new canvas a new id in the same pattern, never a removed one', async () => {
    const stored = manifest();
    const model = canvasesFromManifest(stored);
    const resolve = vi.fn<ResolveMedia>(async (media) =>
      media.map((m) => ({
        kind: 'image' as const,
        body: { id: m.value, type: 'Image', width: 10, height: 20 },
        width: 10,
        height: 20,
        defaultLabel: 'Image Item',
      })),
    );
    // Canvas 4 (the last id) is removed, then a canvas is added.
    const edited = [
      ...model.canvases.slice(0, 3),
      {
        id: 'canvas-new',
        label: 'Added',
        media: [
          {
            title: 'm',
            value: 'http://caddy/h/new.jpg',
            type: MEDIA_TYPES.IMAGE,
            width: 10,
            height: 20,
          },
        ],
      },
    ];
    const saved = await manifestWithCanvases(stored, model, edited, resolve);
    const added = saved.items[3];
    expect(added.id).toBe(`${BASE}/canvas/5`);
    expect(added).toMatchObject({
      type: 'Canvas',
      width: 10,
      height: 20,
      label: { en: ['Added'] },
      items: [
        {
          id: `${BASE}/canvas/5/annotation-page/1`,
          items: [
            {
              target: `${BASE}/canvas/5`,
              motivation: 'painting',
              body: { id: 'http://caddy/h/new.jpg' },
            },
          ],
        },
      ],
    });
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('replaces a media in place: same canvas id and pages, new body and size', async () => {
    const stored = manifest();
    const model = canvasesFromManifest(stored);
    const resolve = vi.fn<ResolveMedia>(async () => [
      {
        kind: 'video',
        body: { id: 'http://caddy/h/clip.mp4', type: 'Video', duration: 9 },
        width: 640,
        height: 360,
        duration: 9,
        defaultLabel: 'Raw Item',
      },
    ]);
    const edited = model.canvases.map((c, i) =>
      i === 1
        ? {
            ...c,
            media: [
              {
                title: 'm',
                value: 'http://caddy/h/clip.mp4',
                type: MEDIA_TYPES.VIDEO,
              },
            ],
          }
        : c,
    );
    const saved = await manifestWithCanvases(stored, model, edited, resolve);
    const canvas = saved.items[1];
    expect(canvas.id).toBe(`${BASE}/canvas/2`);
    expect(canvas).toMatchObject({ width: 640, height: 360, duration: 9 });
    expect(canvas.annotations).toEqual(imageCanvas(2).annotations);
    expect(canvas.label).toEqual(stored.items[1].label);
    const annotation = canvas.items[0].items[0];
    expect(annotation.id).toBe(`${BASE}/canvas/2/annotation/1`);
    expect(annotation.body).toEqual({
      id: 'http://caddy/h/clip.mp4',
      type: 'Video',
      duration: 9,
    });
  });

  it('keeps stored layer bodies and resolves only the new layer', async () => {
    const stored = manifest();
    const model = canvasesFromManifest(stored);
    const resolve = vi.fn<ResolveMedia>(async () => [
      {
        kind: 'image',
        body: { id: 'http://caddy/h/uv.jpg', type: 'Image' },
        width: 400,
        height: 300,
        defaultLabel: 'Image Item',
      },
    ]);
    const edited = model.canvases.map((c, i) =>
      i === 3
        ? {
            ...c,
            media: [
              ...c.media,
              {
                title: 'uv',
                value: 'http://caddy/h/uv.jpg',
                type: MEDIA_TYPES.IMAGE,
                label: 'UV',
              },
            ],
          }
        : c,
    );
    const saved = await manifestWithCanvases(stored, model, edited, resolve);
    expect(resolve).toHaveBeenCalledWith([
      expect.objectContaining({ value: 'http://caddy/h/uv.jpg' }),
    ]);
    const body = saved.items[3].items[0].items[0].body;
    expect(body.type).toBe('Choice');
    expect(body.items.map((b: { label: object }) => b.label)).toEqual([
      { en: ['Visible'] },
      { en: ['Infrared'] },
      { en: ['UV'] },
    ]);
  });

  it('asks for a media only on new or changed canvases', () => {
    const model = canvasesFromManifest(manifest());
    expect(canvasesMissingMedia(model, model.canvases)).toEqual([]);
    const edited = [
      ...model.canvases,
      { id: 'x', media: [{ title: 'm', value: '', type: undefined }] },
    ];
    expect(canvasesMissingMedia(model, edited)).toHaveLength(1);
  });
});
