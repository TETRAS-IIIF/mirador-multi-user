import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import {
  clearManifestCache,
  findCanvas,
  formatSeconds,
  getAnnotationRegion,
  getCanvasPreview,
  getDetailImage,
  getRegionBounds,
  parseSvgShapes,
  resolveCanvasPreview,
} from '../regionPreview';
import { AnnotationRegionPreview } from '../components/AnnotationRegionPreview';
import { Project } from '../../projects/types/types';

const CANVAS = 'http://caddy/abc/manifest.json/1/canvas/2';
const MANIFEST_URL = 'http://caddy/abc/manifest.json';

// Shape of a manifest built by MMU from an uploaded or linked image.
const imageManifest = {
  id: MANIFEST_URL,
  type: 'Manifest',
  items: [
    {
      id: CANVAS,
      type: 'Canvas',
      width: 1000,
      height: 500,
      items: [
        {
          type: 'AnnotationPage',
          items: [
            {
              type: 'Annotation',
              motivation: 'painting',
              body: { id: 'http://caddy/abc/photo.jpg', type: 'Image' },
            },
          ],
        },
      ],
    },
  ],
};

// Shape of a manifest built by MMU from a video.
const videoManifest = {
  id: MANIFEST_URL,
  items: [
    {
      id: CANVAS,
      type: 'Canvas',
      width: 640,
      height: 360,
      duration: 30,
      items: [
        {
          items: [{ body: { id: 'http://caddy/abc/clip.mp4', type: 'Video' } }],
        },
      ],
    },
  ],
};

const projectWith = (manifests: Record<string, unknown>): Project =>
  ({ id: 1, userWorkspace: { manifests, catalog: [], windows: {} } }) as any;

// Target as written by MAEV (IIIFUtils.getIIIFTargetAsFragmentSVGSelector).
const maevAnnotation = (svg: string, fragment = `${CANVAS}#`) => ({
  projectId: 1,
  target: {
    source: CANVAS,
    selector: [
      { type: 'SvgSelector', value: svg },
      { type: 'FragmentSelector', value: fragment },
    ],
  },
});

describe('getAnnotationRegion', () => {
  it('reads canvas, shapes and time range from a MAEV target', () => {
    const region = getAnnotationRegion(
      maevAnnotation(
        "<svg xmlns='http://www.w3.org/2000/svg'><g><path d='M 1 2 L 3 4' fill='red'/></g></svg>",
        `${CANVAS}#t=12,20`,
      ),
    );
    expect(region.canvasId).toBe(CANVAS);
    expect(region.shapes).toEqual([
      { tag: 'path', attrs: { d: 'M 1 2 L 3 4' } },
    ]);
    expect(region.time).toEqual({ start: 12, end: 20 });
  });

  it('reads a rectangle from a string target', () => {
    const region = getAnnotationRegion({
      target: `${CANVAS}#xywh=10,20,30,40`,
    });
    expect(region.canvasId).toBe(CANVAS);
    expect(region.xywh).toEqual({ x: 10, y: 20, w: 30, h: 40, percent: false });
    expect(region.shapes).toEqual([]);
  });

  it('reads percent rectangles and the manifest from partOf', () => {
    const region = getAnnotationRegion({
      target: {
        source: { id: CANVAS, partOf: [{ id: MANIFEST_URL }] },
        selector: {
          type: 'FragmentSelector',
          value: 'xywh=percent:10,10,50,50',
        },
      },
    });
    expect(region.manifestId).toBe(MANIFEST_URL);
    expect(region.xywh?.percent).toBe(true);
  });

  it('falls back to maeData.target.svg', () => {
    const region = getAnnotationRegion({
      target: CANVAS,
      maeData: {
        target: { svg: "<svg><rect x='1' y='2' width='3' height='4'/></svg>" },
      },
    });
    expect(region.shapes[0].tag).toBe('rect');
  });
});

describe('parseSvgShapes', () => {
  it('keeps geometry only: no scripts, handlers or links', () => {
    const shapes = parseSvgShapes(
      `<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script>
        <circle cx='5' cy='6' r='7' onclick='alert(2)' style='x'/>
        <a href='javascript:alert(3)'><polygon points='0,0 1,1'/></a></svg>`,
    );
    expect(shapes).toEqual([
      { tag: 'circle', attrs: { cx: '5', cy: '6', r: '7' } },
      { tag: 'polygon', attrs: { points: '0,0 1,1' } },
    ]);
  });

  it('returns nothing for broken SVG', () => {
    expect(parseSvgShapes('<svg><path d=')).toEqual([]);
  });
});

describe('canvas preview', () => {
  it('uses the image file when there is no image service (MMU manifests)', () => {
    const canvas = findCanvas(imageManifest, CANVAS);
    expect(getCanvasPreview(canvas)).toMatchObject({
      fileUrl: 'http://caddy/abc/photo.jpg',
      width: 1000,
      height: 500,
      imageUrl: 'http://caddy/abc/photo.jpg',
      isTimeBased: false,
    });
  });

  it('asks the IIIF image service for a small image (Presentation 2)', () => {
    const manifest = {
      sequences: [
        {
          canvases: [
            {
              '@id': CANVAS,
              width: 4000,
              height: 3000,
              images: [
                {
                  resource: {
                    '@id':
                      'https://iiif.example.org/img/full/full/0/default.jpg',
                    service: { '@id': 'https://iiif.example.org/img/' },
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const preview = getCanvasPreview(findCanvas(manifest, CANVAS));
    expect(preview.imageUrl).toBe(
      'https://iiif.example.org/img/full/!400,400/0/default.jpg',
    );
  });

  it('has no image for a video canvas without thumbnail', () => {
    const preview = getCanvasPreview(findCanvas(videoManifest, CANVAS));
    expect(preview.isTimeBased).toBe(true);
    expect(preview.imageUrl).toBeUndefined();
  });

  it('formats times', () => {
    expect(formatSeconds(75)).toBe('1:15');
    expect(formatSeconds(3725)).toBe('1:02:05');
  });
});

describe('resolveCanvasPreview', () => {
  beforeEach(() => clearManifestCache());
  afterEach(() => vi.unstubAllGlobals());

  it('uses the manifest JSON saved in the workspace without fetching', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const preview = await resolveCanvasPreview(
      { canvasId: CANVAS, shapes: [] },
      projectWith({ [MANIFEST_URL]: { json: imageManifest } }),
    );
    expect(preview?.imageUrl).toBe('http://caddy/abc/photo.jpg');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches each manifest once and skips the ones without the canvas', async () => {
    const other = 'https://example.org/other.json';
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(url === other ? { items: [] } : imageManifest),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const project = projectWith({ [other]: {}, [MANIFEST_URL]: {} });

    await resolveCanvasPreview({ canvasId: CANVAS, shapes: [] }, project);
    const preview = await resolveCanvasPreview(
      { canvasId: CANVAS, shapes: [] },
      project,
    );

    expect(preview?.width).toBe(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns null when no manifest holds the canvas', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('CORS'))),
    );
    const preview = await resolveCanvasPreview(
      { canvasId: CANVAS, shapes: [] },
      projectWith({ [MANIFEST_URL]: {} }),
    );
    expect(preview).toBeNull();
  });
});

describe('AnnotationRegionPreview', () => {
  beforeEach(() => clearManifestCache());

  it('draws the region over the canvas image', async () => {
    render(
      <AnnotationRegionPreview
        anno={maevAnnotation("<svg><path d='M 0 0 L 10 10'/></svg>")}
        project={projectWith({ [MANIFEST_URL]: { json: imageManifest } })}
      />,
    );
    const overlay = await screen.findByTestId('region-overlay');
    expect(overlay.getAttribute('viewBox')).toBe('0 0 1000 500');
    expect(overlay.querySelector('path')?.getAttribute('d')).toBe(
      'M 0 0 L 10 10',
    );
    expect(screen.getByRole('img').getAttribute('src')).toBe(
      'http://caddy/abc/photo.jpg',
    );
  });

  it('shows the region and time range for a video', async () => {
    const { container } = render(
      <AnnotationRegionPreview
        anno={{ projectId: 1, target: `${CANVAS}#xywh=1,2,3,4&t=5,65` }}
        project={projectWith({ [MANIFEST_URL]: { json: videoManifest } })}
      />,
    );
    await waitFor(() => expect(container.querySelector('rect')).not.toBeNull());
    expect(container.textContent).toContain('0:05 – 1:05');
    expect(container.querySelector('img')).toBeNull();
  });

  it('says when the canvas cannot be found', async () => {
    const { container } = render(
      <AnnotationRegionPreview
        anno={{ projectId: 1, target: CANVAS }}
        project={projectWith({})}
      />,
    );
    await waitFor(() =>
      expect(container.querySelector('[role="progressbar"]')).toBeNull(),
    );
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('zoomed view of the region', () => {
  it('boxes SVG paths, relative commands included, with a margin', () => {
    const region = getAnnotationRegion({
      target: CANVAS,
      maeData: {
        target: {
          svg: "<svg><path d='M 100 100 l 200 0 v 100 h -200 Z'/></svg>",
        },
      },
    });
    // Shape spans 100..300 x 100..200; margin = 10% of 200 = 20.
    expect(getRegionBounds(region, 1000, 1000)).toEqual({
      x: 80,
      y: 80,
      w: 240,
      h: 140,
    });
  });

  it('keeps the box inside the canvas and converts percent rectangles', () => {
    const region = getAnnotationRegion({
      target: `${CANVAS}#xywh=percent:0,0,50,50`,
    });
    expect(getRegionBounds(region, 200, 100)).toEqual({
      x: 0,
      y: 0,
      w: 110,
      h: 60,
    });
  });

  it('has no box without a region', () => {
    expect(
      getRegionBounds(getAnnotationRegion({ target: CANVAS }), 100, 100),
    ).toBeUndefined();
  });

  it('does not hang on a malformed path', () => {
    const region = getAnnotationRegion({
      target: CANVAS,
      maeData: {
        target: { svg: "<svg><path d='M 10 10 L 20 20 Z 5 5'/></svg>" },
      },
    });
    expect(getRegionBounds(region, 100, 100)?.x).toBeLessThan(10);
  });

  it('asks the IIIF service for the region, in image pixels', () => {
    const detail = getDetailImage(
      {
        width: 1000,
        height: 500,
        imageWidth: 2000,
        imageHeight: 1000,
        serviceId: 'https://iiif.example.org/img',
        isTimeBased: false,
      },
      { x: 10, y: 20, w: 100, h: 50 },
    );
    expect(detail).toEqual({
      href: 'https://iiif.example.org/img/20,40,200,100/!400,400/0/default.jpg',
      x: 10,
      y: 20,
      w: 100,
      h: 50,
    });
  });

  it('places the whole image file when there is no service', () => {
    const preview = getCanvasPreview(findCanvas(imageManifest, CANVAS));
    expect(getDetailImage(preview, { x: 1, y: 1, w: 2, h: 2 })).toEqual({
      href: 'http://caddy/abc/photo.jpg',
      x: 0,
      y: 0,
      w: 1000,
      h: 500,
    });
  });

  it('shows the canvas and the zoomed region side by side', async () => {
    render(
      <AnnotationRegionPreview
        anno={{ projectId: 1, target: `${CANVAS}#xywh=100,100,200,100` }}
        project={projectWith({ [MANIFEST_URL]: { json: imageManifest } })}
      />,
    );
    const detail = await screen.findByTestId('region-detail');
    expect(detail.getAttribute('viewBox')).toBe('80 80 240 140');
    expect(detail.querySelector('image')?.getAttribute('href')).toBe(
      'http://caddy/abc/photo.jpg',
    );
    expect(detail.querySelector('rect')).not.toBeNull();
    expect(screen.getByTestId('region-overlay')).toBeTruthy();
  });

  it('shows no zoomed view for a video', async () => {
    render(
      <AnnotationRegionPreview
        anno={{ projectId: 1, target: `${CANVAS}#xywh=1,2,3,4&t=5,65` }}
        project={projectWith({ [MANIFEST_URL]: { json: videoManifest } })}
      />,
    );
    await screen.findByTestId('region-overlay');
    expect(screen.queryByTestId('region-detail')).toBeNull();
  });
});
