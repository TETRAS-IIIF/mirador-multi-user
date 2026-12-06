import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { basename, dirname, join } from 'path';
import { LinkMediaGroupService } from './link-media-group/link-media-group.service';
import { LinkManifestGroupService } from './link-manifest-group/link-manifest-group.service';
import { manifestOrigin, mediaOrigin } from '../enum/origins';
import { UPLOAD_FOLDER } from '../utils/constants';

// Every test file gets its own empty upload folder.
jest.mock('../utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  return {
    ...jest.requireActual('../utils/constants'),
    UPLOAD_FOLDER: fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-upload-')),
  };
});

const put = (...parts: string[]) => {
  mkdirSync(join(UPLOAD_FOLDER, ...parts.slice(0, -1)), { recursive: true });
  writeFileSync(join(UPLOAD_FOLDER, ...parts), 'data');
};

describe('deleting a media removes its files from UPLOAD_FOLDER', () => {
  const mediaService = { findOne: jest.fn(), remove: jest.fn() };
  const service = new LinkMediaGroupService(
    {} as any,
    {} as any,
    {} as any,
    mediaService as any,
  );
  beforeEach(() => {
    mediaService.findOne.mockReset();
    mediaService.remove.mockReset();
  });

  it('uploaded media: file, thumbnail and folder', async () => {
    put('m1', 'photo.jpg');
    put('m1', 'thumbnail.webp');
    put('other', 'keep.jpg');
    mediaService.findOne.mockResolvedValue({
      id: 1,
      origin: mediaOrigin.UPLOAD,
      hash: 'm1',
      path: 'photo.jpg',
    });

    await service.removeMedia(1);

    expect(existsSync(join(UPLOAD_FOLDER, 'm1'))).toBe(false);
    expect(existsSync(join(UPLOAD_FOLDER, 'other', 'keep.jpg'))).toBe(true);
    expect(mediaService.remove).toHaveBeenCalledWith(1);
  });

  it('linked media: its thumbnail and folder', async () => {
    put('l1', 'thumbnail.webp');
    mediaService.findOne.mockResolvedValue({
      id: 2,
      origin: mediaOrigin.LINK,
      hash: 'l1',
      url: 'https://example.org/a.jpg',
    });

    await service.removeMedia(2);

    expect(existsSync(join(UPLOAD_FOLDER, 'l1'))).toBe(false);
  });

  it('keeps a folder that still holds other files', async () => {
    put('m2', 'photo.jpg');
    put('m2', 'unrelated.json');
    mediaService.findOne.mockResolvedValue({
      id: 3,
      origin: mediaOrigin.UPLOAD,
      hash: 'm2',
      path: 'photo.jpg',
    });

    await service.removeMedia(3);

    expect(existsSync(join(UPLOAD_FOLDER, 'm2', 'photo.jpg'))).toBe(false);
    expect(existsSync(join(UPLOAD_FOLDER, 'm2', 'unrelated.json'))).toBe(true);
  });

  it('never deletes outside UPLOAD_FOLDER', async () => {
    const outside = mkdtempSync(join(dirname(UPLOAD_FOLDER), 'mmu-outside-'));
    writeFileSync(join(outside, 'secret.txt'), 'data');
    mediaService.findOne.mockResolvedValue({
      id: 4,
      origin: mediaOrigin.UPLOAD,
      hash: `../${basename(outside)}`,
      path: 'secret.txt',
    });

    await expect(service.removeMedia(4)).rejects.toThrow();

    expect(existsSync(join(outside, 'secret.txt'))).toBe(true);
    expect(mediaService.remove).not.toHaveBeenCalled();
  });
});

describe('deleting a manifest removes its file from UPLOAD_FOLDER', () => {
  const manifestService = { findOne: jest.fn(), remove: jest.fn() };
  const service = new LinkManifestGroupService(
    {} as any,
    manifestService as any,
    {} as any,
    {} as any,
  );

  it.each([manifestOrigin.UPLOAD, manifestOrigin.CREATE])(
    '%s manifest: file and folder',
    async (origin) => {
      put(`mf-${origin}`, 'manifest.json');
      manifestService.findOne.mockResolvedValue({
        id: 5,
        origin,
        hash: `mf-${origin}`,
        path: 'manifest.json',
      });

      await service.removeManifest(5);

      expect(existsSync(join(UPLOAD_FOLDER, `mf-${origin}`))).toBe(false);
      expect(manifestService.remove).toHaveBeenCalledWith(5);
    },
  );
});
