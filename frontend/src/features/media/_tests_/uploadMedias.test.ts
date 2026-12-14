import { describe, expect, it, vi } from 'vitest';
import {
  isHiddenFile,
  reuploadErrorKey,
  splitFilesForUpload,
  uploadFilesSequentially,
} from '../utils/uploadMedias.ts';
import { MediaUploadError } from '../api/createMedia.ts';

const makeFile = (name: string, type = 'image/jpeg', sizeMb = 1) => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: sizeMb * 1024 * 1024 });
  return file;
};

const withRelativePath = (file: File, path: string) => {
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
};

describe('isHiddenFile', () => {
  it('detects dot files and files inside dot folders', () => {
    expect(isHiddenFile(makeFile('.DS_Store'))).toBe(true);
    expect(
      isHiddenFile(withRelativePath(makeFile('config'), 'scans/.git/config')),
    ).toBe(true);
    expect(
      isHiddenFile(withRelativePath(makeFile('p01.jpg'), 'scans/p01.jpg')),
    ).toBe(false);
  });
});

describe('splitFilesForUpload', () => {
  it('rejects video, audio and oversized files, drops hidden files', () => {
    const { accepted, rejected } = splitFilesForUpload(
      [
        makeFile('a.jpg'),
        makeFile('clip.mp4', 'video/mp4'),
        makeFile('song.mp3', 'audio/mpeg'),
        makeFile('huge.tif', 'image/tiff', 50),
        makeFile('.DS_Store', ''),
        makeFile('notes.pdf', 'application/pdf'),
      ],
      10,
    );
    expect(accepted.map((f) => f.name)).toEqual(['a.jpg', 'notes.pdf']);
    expect(rejected).toEqual([
      { name: 'clip.mp4', reason: 'unsupported' },
      { name: 'song.mp3', reason: 'unsupported' },
      { name: 'huge.tif', reason: 'tooLarge' },
    ]);
  });

  it('rejects file types the backend refuses (SVG, executables, no extension)', () => {
    const { accepted, rejected } = splitFilesForUpload(
      [
        makeFile('page.HTML', 'text/html'),
        makeFile('notes.md', ''),
        makeFile('logo.svg', 'image/svg+xml'),
        makeFile('run.exe', 'application/octet-stream'),
        makeFile('README', ''),
      ],
      10,
    );
    expect(accepted.map((f) => f.name)).toEqual(['page.HTML', 'notes.md']);
    expect(rejected.map((r) => r.name)).toEqual([
      'logo.svg',
      'run.exe',
      'README',
    ]);
  });

  it('skips the size check when the limit is unknown', () => {
    const { accepted } = splitFilesForUpload(
      [makeFile('huge.tif', 'image/tiff', 5000)],
      Number.NaN,
    );
    expect(accepted).toHaveLength(1);
  });
});

describe('uploadFilesSequentially', () => {
  it('uploads one file at a time, in order', async () => {
    const order: string[] = [];
    let running = 0;
    let maxRunning = 0;
    const upload = vi.fn(async (file: File) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      order.push(file.name);
      running--;
      return `created ${file.name}`;
    });

    const summary = await uploadFilesSequentially(
      [makeFile('1.jpg'), makeFile('2.jpg'), makeFile('3.jpg')],
      upload,
    );

    expect(order).toEqual(['1.jpg', '2.jpg', '3.jpg']);
    expect(maxRunning).toBe(1);
    expect(summary).toEqual({
      uploaded: 3,
      rejected: [],
      results: ['created 1.jpg', 'created 2.jpg', 'created 3.jpg'],
    });
  });

  it('keeps going after a failure and reports why each file failed', async () => {
    const upload = vi.fn(async (file: File) => {
      if (file.name === 'big.jpg') throw new MediaUploadError(413);
      if (file.name === 'bad.bin') throw new MediaUploadError(415);
      if (file.name === 'huge.png')
        throw new MediaUploadError(422, 'IMAGE_TOO_LARGE');
      if (file.name === 'broken.png')
        throw new MediaUploadError(422, 'IMAGE_UNREADABLE');
      if (file.name === 'boom.jpg') throw new Error('network');
    });
    const progress = vi.fn();

    const summary = await uploadFilesSequentially(
      [
        makeFile('big.jpg'),
        makeFile('ok.jpg'),
        makeFile('bad.bin'),
        makeFile('huge.png'),
        makeFile('broken.png'),
        makeFile('boom.jpg'),
      ],
      upload,
      progress,
    );

    expect(upload).toHaveBeenCalledTimes(6);
    expect(summary).toEqual({
      uploaded: 1,
      rejected: [
        { name: 'big.jpg', reason: 'tooLarge' },
        { name: 'bad.bin', reason: 'unsupported' },
        { name: 'huge.png', reason: 'imageTooLarge' },
        { name: 'broken.png', reason: 'unreadableImage' },
        { name: 'boom.jpg', reason: 'server' },
      ],
      results: [undefined],
    });
    expect(progress).toHaveBeenLastCalledWith(6, 6);
  });
});

describe('reuploadErrorKey', () => {
  it.each([
    [415, undefined, 'unmatchingExtensionError'],
    [413, undefined, 'mediaTooLarge'],
    [422, 'IMAGE_TOO_LARGE', 'imageTooLargeError'],
    [422, 'IMAGE_UNREADABLE', 'unreadableImageError'],
    [422, undefined, 'uploadFailed'],
    [500, undefined, 'uploadFailed'],
    [0, undefined, 'uploadFailed'],
  ])('maps %i %s to %s', (status, code, key) => {
    expect(reuploadErrorKey(status, code)).toBe(key);
  });
});
