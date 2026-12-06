import { UnsupportedMediaTypeException } from '@nestjs/common';
import { fileFilterMedia, isAllowedMediaFile } from './fileFilterMedia';

describe('isAllowedMediaFile', () => {
  it.each([
    ['photo.jpg', 'image/jpeg'],
    ['PHOTO.JPEG', 'image/jpeg'],
    ['scan.tiff', 'image/tiff'],
    ['page.html', 'text/html'],
    ['page.html', 'text/plain;charset=utf-8'], // text editor re-upload
    ['notes.md', ''],
    ['data.csv', 'application/vnd.ms-excel'],
    ['manifest.json', 'application/json'],
    ['paper.pdf', 'application/pdf'],
    ['report.docx', 'application/octet-stream'],
  ])('accepts %s (%s)', (name, mime) => {
    expect(isAllowedMediaFile(name, mime)).toBe(true);
  });

  it.each([
    ['logo.svg', 'image/svg+xml'],
    ['logo.svg', 'application/octet-stream'],
    ['clip.mp4', 'video/mp4'],
    ['song.mp3', 'audio/mpeg'],
    ['run.exe', 'application/octet-stream'],
    ['no-extension', 'text/html'],
    ['page.xht', 'application/xhtml+xml'],
    ['fake.png', 'text/html'],
    ['fake.jpg', 'image/svg+xml'],
    ['page.html', 'image/svg+xml'],
    ['page.html.svg', 'image/svg+xml'],
    [undefined, 'image/png'],
  ])('refuses %s (%s)', (name, mime) => {
    expect(isAllowedMediaFile(name, mime)).toBe(false);
  });
});

describe('fileFilterMedia', () => {
  it('passes an allowed file to multer', () => {
    const callback = jest.fn();
    fileFilterMedia(
      {},
      { originalname: 'a.png', mimetype: 'image/png' },
      callback,
    );
    expect(callback).toHaveBeenCalledWith(null, true);
  });

  it('refuses any other file with a 415', () => {
    const callback = jest.fn();
    fileFilterMedia(
      {},
      { originalname: 'a.svg', mimetype: 'image/svg+xml' },
      callback,
    );
    expect(callback).toHaveBeenCalledWith(
      expect.any(UnsupportedMediaTypeException),
      false,
    );
  });
});
