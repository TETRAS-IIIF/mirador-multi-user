import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { UPLOAD_FOLDER } from './constants';
import { removeUploadedFile } from './removeUploadedFile';

jest.mock('./constants', () => {
  const { mkdtempSync } = jest.requireActual('fs');
  const { tmpdir } = jest.requireActual('os');
  const { join } = jest.requireActual('path');
  return { UPLOAD_FOLDER: mkdtempSync(join(tmpdir(), 'mmu-remove-')) };
});

describe('removeUploadedFile', () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-outside-'));
  afterAll(() => {
    fs.rmSync(UPLOAD_FOLDER, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it('removes a file of the upload folder, and ignores a missing one', async () => {
    const file = path.join(UPLOAD_FOLDER, 'a.png');
    fs.writeFileSync(file, 'x');
    await removeUploadedFile(file);
    expect(fs.existsSync(file)).toBe(false);
    await removeUploadedFile(file);
    await removeUploadedFile(undefined);
  });

  it('leaves files outside the upload folder', async () => {
    const file = path.join(outside, 'a.png');
    fs.writeFileSync(file, 'x');
    await removeUploadedFile(
      `${UPLOAD_FOLDER}/../${path.basename(outside)}/a.png`,
    );
    expect(fs.existsSync(file)).toBe(true);
  });
});
