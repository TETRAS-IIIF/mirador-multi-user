import { describe, expect, it } from 'vitest';
import {
  collectDroppedFiles,
  isFileDrag,
} from '../utils/collectDroppedFiles.ts';

type FakeEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (f: File) => void, ko: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (ok: (e: FakeEntry[]) => void) => void;
  };
};

const fileEntry = (name: string): FakeEntry => ({
  isFile: true,
  isDirectory: false,
  name,
  file: (ok) => ok(new File(['x'], name, { type: 'image/png' })),
});

// Returns its children in batches of two, like browsers do with larger sizes.
const dirEntry = (name: string, children: FakeEntry[]): FakeEntry => ({
  isFile: false,
  isDirectory: true,
  name,
  createReader: () => {
    let offset = 0;
    return {
      readEntries: (ok) => {
        ok(children.slice(offset, offset + 2));
        offset += 2;
      },
    };
  },
});

const makeDataTransfer = (entries: (FakeEntry | null)[], files: File[] = []) =>
  ({
    types: ['Files'],
    files,
    items: entries.map((entry) => ({
      kind: 'file',
      webkitGetAsEntry: () => entry,
    })),
  }) as unknown as DataTransfer;

describe('collectDroppedFiles', () => {
  it('walks dropped folders and subfolders, reading every batch', async () => {
    const dataTransfer = makeDataTransfer([
      fileEntry('loose.png'),
      dirEntry('scans', [
        fileEntry('p01.png'),
        fileEntry('p02.png'),
        fileEntry('p03.png'),
        dirEntry('annex', [fileEntry('a01.png')]),
        dirEntry('.git', [fileEntry('HEAD')]),
      ]),
    ]);

    const files = await collectDroppedFiles(dataTransfer);

    expect(files.map((f) => f.name).sort()).toEqual([
      'a01.png',
      'loose.png',
      'p01.png',
      'p02.png',
      'p03.png',
    ]);
  });

  it('falls back to plain files when entries are not available', async () => {
    const plain = new File(['x'], 'plain.png');
    const files = await collectDroppedFiles(makeDataTransfer([null], [plain]));
    expect(files).toEqual([plain]);
  });
});

describe('isFileDrag', () => {
  it('is true only for drags carrying files', () => {
    expect(isFileDrag({ types: ['Files'] } as unknown as DataTransfer)).toBe(
      true,
    );
    expect(
      isFileDrag({ types: ['text/plain'] } as unknown as DataTransfer),
    ).toBe(false);
    expect(isFileDrag(null)).toBe(false);
  });
});
