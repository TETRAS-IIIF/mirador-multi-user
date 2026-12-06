import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fileServerPathUrl,
  fileServerUrl,
  hostedFileUrl,
  imageServiceBaseUrl,
  mediaThumbnailUrl,
  THUMBNAIL_FILE_NAME,
  uploadedFileUrl,
} from './mediaUrls.ts';

const FILES = 'https://files.example.org';

describe('mediaUrls', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_CADDY_URL', FILES);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads the file server URL', () => {
    expect(fileServerUrl()).toBe(FILES);
  });

  it('builds the URL of an uploaded file', () => {
    expect(uploadedFileUrl('h1', 'photo.png')).toBe(`${FILES}/h1/photo.png`);
  });

  it('builds the URL of a hosted media or manifest from hash and path', () => {
    expect(hostedFileUrl({ hash: 'h1', path: 'manifest.json' })).toBe(
      `${FILES}/h1/manifest.json`,
    );
  });

  it('keeps the previous output for missing parts', () => {
    expect(hostedFileUrl({ hash: 'h1' })).toBe(`${FILES}/h1/undefined`);
  });

  it('builds the thumbnail URL of a media', () => {
    expect(THUMBNAIL_FILE_NAME).toBe('thumbnail.webp');
    expect(mediaThumbnailUrl({ hash: 'h1' })).toBe(
      `${FILES}/h1/thumbnail.webp`,
    );
  });

  it('builds the URL of any path on the file server', () => {
    expect(fileServerPathUrl('h1/workspace.json')).toBe(
      `${FILES}/h1/workspace.json`,
    );
  });

  it('has no image service yet', () => {
    expect(imageServiceBaseUrl({ hash: 'h1', path: 'a.png' })).toBeUndefined();
  });
});
