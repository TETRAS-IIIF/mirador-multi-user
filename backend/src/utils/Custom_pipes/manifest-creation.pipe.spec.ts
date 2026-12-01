import { BadRequestException } from '@nestjs/common';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import * as sharp from 'sharp';
import { of } from 'rxjs';
import {
  buildCanvas,
  MediaInterceptor,
  ResolvedMedia,
} from './manifest-creation.pipe';
import * as utils from './utils';
import { UPLOAD_FOLDER } from '../constants';

// Every test file gets its own empty upload folder.
jest.mock('../constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  return {
    ...jest.requireActual('../constants'),
    UPLOAD_FOLDER: fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-upload-')),
  };
});

jest.mock('./utils', () => ({
  ...jest.requireActual('./utils'),
  isVideo: jest.fn(async () => false),
  isPeerTubeVideo: jest.fn(async () => false),
  isImage: jest.fn(async () => true),
}));
jest.mock('sharp', () =>
  jest.fn(() => ({
    metadata: async () => ({ width: 4000, height: 3000 }),
  })),
);

const image = (id: string, width = 4000, height = 3000): ResolvedMedia => ({
  kind: 'image',
  width,
  height,
  defaultLabel: 'Image Item',
  body: { id, type: 'Image', format: 'Image/image/jpeg', width, height },
});

const BASE = 'http://caddy/abc/my-manifest.json';

describe('buildCanvas', () => {
  it('keeps a plain painting body for a single media', () => {
    const canvas = buildCanvas(BASE, 1, { layers: [image('a.jpg')] });
    expect(canvas.id).toBe(`${BASE}/canvas/1`);
    expect(canvas.label).toEqual({ en: ['Image Item'] });
    const annotation = canvas.items[0].items[0];
    expect(annotation.target).toBe(canvas.id);
    expect(annotation.body).toEqual(image('a.jpg').body);
  });

  it('uses the label given by the form', () => {
    const canvas = buildCanvas(BASE, 2, {
      label: ' f. 2r ',
      layers: [image('a.jpg')],
    });
    expect(canvas.label).toEqual({ en: ['f. 2r'] });
  });

  it('makes a Choice of the layers, the first one being the default', () => {
    const canvas = buildCanvas(BASE, 3, {
      label: 'f. 3',
      layers: [
        { ...image('vis.jpg', 7200, 5400), label: 'Visible' },
        { ...image('ir.jpg', 3600, 2700), label: 'Infrared 940 nm' },
        { ...image('uv.jpg') },
      ],
    });
    // The canvas takes the size of the default layer.
    expect(canvas).toMatchObject({ width: 7200, height: 5400 });
    const body = canvas.items[0].items[0].body as any;
    expect(body.type).toBe('Choice');
    expect(body.items.map((i: any) => i.id)).toEqual([
      'vis.jpg',
      'ir.jpg',
      'uv.jpg',
    ]);
    expect(body.items.map((i: any) => i.label.en[0])).toEqual([
      'Visible',
      'Infrared 940 nm',
      'Layer 3',
    ]);
  });

  it('refuses layers that are not images', () => {
    const video: ResolvedMedia = { ...image('v.mp4'), kind: 'video' };
    expect(() =>
      buildCanvas(BASE, 1, { layers: [image('a.jpg'), video] }),
    ).toThrow(BadRequestException);
  });

  it('refuses a canvas without media', () => {
    expect(() => buildCanvas(BASE, 1, { layers: [] })).toThrow(
      BadRequestException,
    );
  });
});

describe('MediaInterceptor', () => {
  const fetchMock = jest.fn(async () => ({
    ok: true,
    headers: new Headers({ 'Content-Type': 'image/jpeg' }),
    arrayBuffer: async () => new ArrayBuffer(8),
  }));

  // MMU's files are read from UPLOAD_FOLDER, never fetched.
  beforeAll(() => {
    for (const file of [
      'h/vis.jpg',
      'h/ir.jpg',
      'h/2.jpg',
      'h/a.jpg',
      'h1/scan.tif',
    ]) {
      mkdirSync(join(UPLOAD_FOLDER, file, '..'), { recursive: true });
      writeFileSync(join(UPLOAD_FOLDER, file), 'image');
    }
  });

  beforeEach(() => {
    process.env.CADDY_URL = 'http://caddy';
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockClear();
    (sharp as unknown as jest.Mock).mockClear();
  });

  const run = async (body: any) => {
    const request = { body };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as any;
    await new MediaInterceptor().intercept(context, {
      handle: () => of(null),
    });
    return request.body.processedManifest;
  };

  it('builds one canvas per form canvas, with unique ids', async () => {
    const manifest = await run({
      title: 'Tlotzin map',
      manifestThumbnail: '',
      manifestMedias: [
        {
          label: 'f. 1',
          media: [
            { value: 'http://caddy/h/vis.jpg', label: 'Visible' },
            { value: 'http://caddy/h/ir.jpg', label: 'Infrared' },
          ],
        },
        { media: [{ value: 'http://caddy/h/2.jpg' }] },
      ],
    });
    expect(manifest.items).toHaveLength(2);
    const [first, second] = manifest.items;
    expect(first.id).not.toBe(second.id);
    expect(first.label).toEqual({ en: ['f. 1'] });
    expect(first.items[0].items[0].body.type).toBe('Choice');
    expect(second.label).toEqual({ en: ['Image Item'] });
    expect(second.items[0].items[0].body.type).toBe('Image');
    expect(utils.isImage).toHaveBeenCalledTimes(3);
    // Sizes read from the upload folder, nothing downloaded.
    expect(sharp).toHaveBeenCalledTimes(3);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads localhost media from the upload folder, keeps their URL', async () => {
    const manifest = await run({
      title: 'Local',
      manifestThumbnail: '',
      manifestMedias: [{ media: [{ value: 'http://localhost:9000/h/a.jpg' }] }],
    });
    expect(utils.isImage).toHaveBeenLastCalledWith('http://caddy/h/a.jpg', {
      trustedHost: 'caddy',
    });
    expect(sharp).toHaveBeenCalledWith(Buffer.from('image'));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(manifest.items[0].items[0].items[0].body.id).toBe(
      'http://localhost:9000/h/a.jpg',
    );
  });

  it('never fetches an external image: the browser sends its size', async () => {
    const manifest = await run({
      title: 'External',
      manifestThumbnail: '',
      manifestMedias: [
        {
          media: [
            {
              value: 'https://images.example.org/p.png',
              width: 1200,
              height: 800,
            },
          ],
        },
      ],
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(manifest.items[0]).toMatchObject({ width: 1200, height: 800 });
    expect(manifest.items[0].items[0].items[0].body.format).toBe(
      'Image/image/png',
    );
  });

  it('refuses an external image whose size is unknown', async () => {
    await expect(
      run({
        title: 'External',
        manifestThumbnail: '',
        manifestMedias: [
          {
            media: [
              // Not a positive integer: ignored.
              { value: 'https://images.example.org/p.jpg', width: -1 },
            ],
          },
        ],
      }),
    ).rejects.toThrow(
      /size of https:\/\/images\.example\.org\/p\.jpg is unknown/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads public file-server URLs from the upload folder', async () => {
    process.env.CADDY_URL = 'https://files.example.org';
    await run({
      title: 'Hosted',
      manifestThumbnail: '',
      manifestMedias: [
        { media: [{ value: 'https://files.example.org/h1/scan.tif' }] },
      ],
    });
    expect(utils.isImage).toHaveBeenLastCalledWith('http://caddy/h1/scan.tif', {
      trustedHost: 'caddy',
    });
    expect(sharp).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses MMU paths leaving the upload folder', async () => {
    await expect(
      run({
        title: 'Escape',
        manifestThumbnail: '',
        manifestMedias: [
          {
            media: [{ value: 'http://localhost:9000/h/..%2F..%2Fsecret.jpg' }],
          },
        ],
      }),
    ).rejects.toThrow(/Invalid media path/);
    expect(sharp).not.toHaveBeenCalled();
  });

  it('requires a title', async () => {
    await expect(
      run({ manifestThumbnail: '', manifestMedias: [] }),
    ).rejects.toThrow(BadRequestException);
  });
});
