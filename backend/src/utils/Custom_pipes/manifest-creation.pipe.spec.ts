import { BadRequestException } from '@nestjs/common';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import sharp from 'sharp';
import { of } from 'rxjs';
import {
  buildCanvas,
  MediaInterceptor,
  ResolvedMedia,
} from './manifest-creation.pipe';
import * as utils from './utils';
import { UPLOAD_FOLDER } from '../constants';
import { validateManifest } from '../iiif-validation/manifest-validator';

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
  body: { id, type: 'Image', format: 'image/jpeg', width, height },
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
      'img/photo.jpg',
      'img/photo.jpeg',
      'img/pic.png',
      'img/scan.tif',
      'img/scan.tiff',
      'img/anim.gif',
      'img/modern.webp',
      'img/a~b.jpg',
      'img/my photo #1.JPG',
    ]) {
      mkdirSync(join(UPLOAD_FOLDER, file, '..'), { recursive: true });
      writeFileSync(join(UPLOAD_FOLDER, file), 'image');
    }
    // BMP sizes are read from the header: 4000 x -3000 (top-down rows).
    const bmp = Buffer.alloc(54);
    bmp.write('BM', 0, 'latin1');
    bmp.writeUInt32LE(40, 14);
    bmp.writeInt32LE(4000, 18);
    bmp.writeInt32LE(-3000, 22);
    writeFileSync(join(UPLOAD_FOLDER, 'img/old.bmp'), bmp);
  });

  beforeEach(() => {
    delete process.env.IIIF_IMAGE_SERVER_URL;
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
    // What the form builds passes MMU's own IIIF check.
    expect(validateManifest(manifest)).toEqual({
      valid: true,
      version: 3,
      issues: [],
    });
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
    expect(sharp).toHaveBeenCalledWith(Buffer.from('image'), {
      limitInputPixels: 1_000_000_000,
    });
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
    expect(manifest.items[0].items[0].items[0].body.format).toBe('image/png');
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

  it('keeps the file URL and adds no image service by default', async () => {
    const manifest = await run({
      title: 'Plain',
      manifestThumbnail: 'http://caddy/img/thumbnail.webp',
      manifestMedias: [
        {
          media: [
            { value: 'http://caddy/img/photo.jpg', width: 10, height: 20 },
          ],
        },
      ],
    });
    const body = manifest.items[0].items[0].items[0].body;
    expect(body).toEqual({
      id: 'http://caddy/img/photo.jpg',
      type: 'Image',
      format: 'image/jpeg',
      width: 10,
      height: 20,
    });
    // The browser's size is used: the file is not read.
    expect(sharp).not.toHaveBeenCalled();
    expect(manifest.thumbnail).toEqual([
      {
        id: 'http://caddy/img/thumbnail.webp',
        type: 'Image',
        format: 'image/webp',
      },
    ]);
  });

  it('writes no thumbnail when the form gives none', async () => {
    const manifest = await run({
      title: 'No thumbnail',
      manifestThumbnail: '',
      manifestMedias: [],
    });
    expect(manifest).not.toHaveProperty('thumbnail');
  });

  describe('with an image server', () => {
    const SERVER = 'https://iiif.example.org';
    beforeEach(() => {
      process.env.IIIF_IMAGE_SERVER_URL = `${SERVER}/`;
    });

    const bodyOf = async (value: string, extra = {}) => {
      const manifest = await run({
        title: 'Served',
        manifestThumbnail: '',
        manifestMedias: [{ media: [{ value, ...extra }] }],
      });
      return { manifest, body: manifest.items[0].items[0].items[0].body };
    };

    it.each([
      ['photo.jpg', 'image/jpeg'],
      ['photo.jpeg', 'image/jpeg'],
      ['pic.png', 'image/png'],
      ['scan.tif', 'image/tiff'],
      ['scan.tiff', 'image/tiff'],
      ['anim.gif', 'image/gif'],
      ['old.bmp', 'image/bmp'],
    ])('adds an ImageService3 to %s', async (file, format) => {
      const { manifest, body } = await bodyOf(`http://caddy/img/${file}`, {
        width: 10,
        height: 20,
      });
      // Valid IIIF v3 image body; the file URL stays its id.
      expect(body).toEqual({
        id: `http://caddy/img/${file}`,
        type: 'Image',
        format,
        // Size of the file, as the image server reports it.
        width: 4000,
        height: 3000,
        service: [
          {
            id: `${SERVER}/iiif/3/img~${file}`,
            type: 'ImageService3',
            profile: 'level2',
          },
        ],
      });
      expect(manifest.items[0]).toMatchObject({ width: 4000, height: 3000 });
    });

    it('encodes the file name as one path segment', async () => {
      const { body } = await bodyOf('http://caddy/img/my%20photo%20%231.JPG');
      expect(body.service[0].id).toBe(
        `${SERVER}/iiif/3/img~my%20photo%20%231.JPG`,
      );
      expect(body.format).toBe('image/jpeg');
    });

    it('serves localhost URLs of MMU files too', async () => {
      const { body } = await bodyOf('http://localhost:9000/img/pic.png');
      expect(body.id).toBe('http://localhost:9000/img/pic.png');
      expect(body.service[0].id).toBe(`${SERVER}/iiif/3/img~pic.png`);
    });

    it('swaps the size of images turned by their EXIF orientation', async () => {
      (sharp as unknown as jest.Mock).mockImplementationOnce(() => ({
        metadata: async () => ({ width: 4000, height: 3000, orientation: 6 }),
      }));
      const { body } = await bodyOf('http://caddy/img/photo.jpg');
      expect(body).toMatchObject({ width: 3000, height: 4000 });
    });

    it.each([
      ['WebP, unreadable by the image server', 'http://caddy/img/modern.webp'],
      ['a ~ in the file name', 'http://caddy/img/a~b.jpg'],
      ['an external image', 'https://images.example.org/p.jpg'],
      ['a missing file', 'http://caddy/img/missing.jpg'],
    ])('adds no service for %s', async (_, value) => {
      (sharp as unknown as jest.Mock).mockImplementationOnce(() => ({
        metadata: async () => {
          throw new Error('Input file is missing');
        },
      }));
      const { body } = await bodyOf(value, { width: 10, height: 20 });
      expect(body).not.toHaveProperty('service');
      expect(body).toMatchObject({ id: value, width: 10, height: 20 });
    });

    it('gives the thumbnail its image service when it has one', async () => {
      const thumbnail = async (url: string) =>
        (
          await run({
            title: 'Thumb',
            manifestThumbnail: url,
            manifestMedias: [],
          })
        ).thumbnail;
      expect(await thumbnail('http://caddy/img/pic.png')).toEqual([
        {
          id: 'http://caddy/img/pic.png',
          type: 'Image',
          format: 'image/png',
          service: [
            {
              id: `${SERVER}/iiif/3/img~pic.png`,
              type: 'ImageService3',
              profile: 'level2',
            },
          ],
        },
      ]);
      expect(await thumbnail('http://caddy/img/thumbnail.webp')).toEqual([
        {
          id: 'http://caddy/img/thumbnail.webp',
          type: 'Image',
          format: 'image/webp',
        },
      ]);
    });
  });

  it('requires a title', async () => {
    await expect(
      run({ manifestThumbnail: '', manifestMedias: [] }),
    ).rejects.toThrow(BadRequestException);
  });
});
