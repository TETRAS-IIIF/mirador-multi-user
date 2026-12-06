import { UPLOAD_FOLDER } from './constants';
import {
  fileServerBaseUrl,
  internalFileUrl,
  THUMBNAIL_FILE_NAME,
  uploadDir,
  uploadedFileUrl,
} from './upload-urls';

describe('upload-urls', () => {
  const saved = process.env.CADDY_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.CADDY_URL;
    else process.env.CADDY_URL = saved;
  });

  it('names the upload folder of a hash', () => {
    expect(uploadDir('abc123')).toBe(`${UPLOAD_FOLDER}/abc123`);
  });

  it('keeps the thumbnail file name', () => {
    expect(THUMBNAIL_FILE_NAME).toBe('thumbnail.webp');
  });

  it('builds the public URL of an uploaded file', () => {
    process.env.CADDY_URL = 'https://files.example.org';
    expect(uploadedFileUrl('h1', 'my-manifest.json')).toBe(
      'https://files.example.org/h1/my-manifest.json',
    );
  });

  it('uses CADDY_URL as configured, like the URLs already stored', () => {
    process.env.CADDY_URL = 'https://files.example.org/';
    expect(uploadedFileUrl('h1', 'a.png')).toBe(
      'https://files.example.org//h1/a.png',
    );
  });

  it('trims trailing slashes from the base URL', () => {
    process.env.CADDY_URL = 'https://files.example.org//';
    expect(fileServerBaseUrl()).toBe('https://files.example.org');
    delete process.env.CADDY_URL;
    expect(fileServerBaseUrl()).toBe('');
  });

  it('builds the internal file server URL', () => {
    expect(internalFileUrl('h1/a.png')).toBe('http://caddy/h1/a.png');
  });
});
