// jsdom's ESM dependencies don't load under Jest; HTML post-treatment is not
// under test here.
jest.mock('./htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: (html: string) => html,
}));

import { HttpException } from '@nestjs/common';
import { of } from 'rxjs';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import sharp from 'sharp';
import { SharpPipeInterceptor } from './sharp.pipe';
import { uploadDir } from '../upload-urls';
import { IMAGE_TOO_LARGE, IMAGE_UNREADABLE } from '../image-input';

jest.mock('../constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  return {
    ...jest.requireActual('../constants'),
    UPLOAD_FOLDER: fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-sharp-pipe-')),
  };
});

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#c00' } })
    .png()
    .toBuffer();

describe('SharpPipeInterceptor', () => {
  const interceptor = new SharpPipeInterceptor();
  const previous = process.env.MEDIA_MAX_INPUT_PIXELS;
  const next = { handle: jest.fn(() => of('handled')) };

  beforeEach(() => {
    next.handle.mockClear();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (previous === undefined) delete process.env.MEDIA_MAX_INPUT_PIXELS;
    else process.env.MEDIA_MAX_INPUT_PIXELS = previous;
  });

  const contextFor = (request: any) =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as any;

  /** A first upload, as multer leaves it: UPLOAD_FOLDER/<hash>/<name>. */
  const firstUpload = async (content: Buffer, name = 'scan.png') => {
    const hash = `h${Math.random().toString(16).slice(2)}`;
    const dir = uploadDir(hash);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
    return {
      dir,
      request: {
        generatedHash: hash,
        body: {},
        file: {
          originalname: name,
          mimetype: 'image/png',
          destination: dir,
          path: path.join(dir, name),
        },
      },
    };
  };

  /** The error the interceptor throws, or undefined. */
  const errorOf = (promise: Promise<unknown>): Promise<any> =>
    promise.then(
      () => undefined,
      (error) => error,
    );

  it('writes the thumbnail of an image under the limit and goes on', async () => {
    const { dir, request } = await firstUpload(await png(40, 30));
    await interceptor.intercept(contextFor(request), next);
    expect(next.handle).toHaveBeenCalled();
    expect(request).toMatchObject({ fileType: 'image' });
    expect(fs.readdirSync(dir).sort()).toEqual(['scan.png', 'thumbnail.webp']);
  });

  it('refuses an image over the limit with a 422 and removes its folder', async () => {
    process.env.MEDIA_MAX_INPUT_PIXELS = '1000';
    const { dir, request } = await firstUpload(await png(40, 30));
    const error: any = await errorOf(
      interceptor.intercept(contextFor(request), next),
    );
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(422);
    expect(error.getResponse()).toMatchObject({
      error: IMAGE_TOO_LARGE,
      message: expect.stringContaining('40 x 30 pixels'),
    });
    expect(next.handle).not.toHaveBeenCalled();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('refuses an unreadable image with a 422 and removes its folder', async () => {
    const { dir, request } = await firstUpload(Buffer.from('not a png'));
    const error: any = await errorOf(
      interceptor.intercept(contextFor(request), next),
    );
    expect(error.getStatus()).toBe(422);
    expect(error.getResponse()).toMatchObject({ error: IMAGE_UNREADABLE });
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('on a refused re-upload, removes only the temporary file', async () => {
    process.env.MEDIA_MAX_INPUT_PIXELS = '1000';
    // The media's folder, inside the upload folder as in production.
    const dir = uploadDir(`r${Math.random().toString(16).slice(2)}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'scan.png'), 'current');
    fs.writeFileSync(path.join(dir, 'thumbnail.webp'), 'current thumbnail');
    const temp = path.join(dir, '.reupload-x');
    fs.writeFileSync(temp, await png(40, 30));
    const request = {
      reuploadTarget: { dir, file: path.join(dir, 'scan.png') },
      body: {},
      file: {
        originalname: 'scan.png',
        mimetype: 'image/png',
        destination: dir,
        path: temp,
      },
    };
    const error: any = await errorOf(
      interceptor.intercept(contextFor(request), next),
    );
    expect(error.getStatus()).toBe(422);
    expect(fs.readdirSync(dir).sort()).toEqual(['scan.png', 'thumbnail.webp']);
    expect(fs.readFileSync(path.join(dir, 'thumbnail.webp'), 'utf-8')).toBe(
      'current thumbnail',
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('never removes a file outside the upload folder', async () => {
    process.env.MEDIA_MAX_INPUT_PIXELS = '1000';
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-outside-'));
    const file = path.join(outside, 'scan.png');
    fs.writeFileSync(file, await png(40, 30));
    const request = {
      body: {},
      file: {
        originalname: 'scan.png',
        mimetype: 'image/png',
        destination: outside,
        path: file,
      },
    };
    const error: any = await errorOf(
      interceptor.intercept(contextFor(request), next),
    );
    expect(error.getStatus()).toBe(422);
    expect(fs.existsSync(file)).toBe(true);
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it('marks other files as OTHER without touching them', async () => {
    const request = {
      body: {},
      file: {
        originalname: 'notes.txt',
        mimetype: 'text/plain',
        destination: '/nowhere',
        path: '/nowhere/notes.txt',
      },
    };
    await interceptor.intercept(contextFor(request), next);
    expect(request).toMatchObject({ fileType: 'other' });
    expect(next.handle).toHaveBeenCalled();
  });
});
