import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parseArgs, processAll, run, SnapshotStore } from './cli';

/** In-memory database: snapshot ids and hashes, and their stored content. */
function memoryStore(
  rows: { id: number; hash: string | null }[],
  contents: Map<number, string>,
): SnapshotStore {
  return {
    snapshots: async () =>
      rows.map((row) => ({ ...row, moved: contents.has(row.id) })),
    content: async (id) => contents.get(id) ?? null,
    insertContent: async (id, workspace) => {
      if (contents.has(id)) return false;
      contents.set(id, workspace);
      return true;
    },
    close: async () => undefined,
  };
}

describe('snapshots:move-to-db command', () => {
  let uploadDir: string;
  let contents: Map<number, string>;
  const rows = [
    { id: 1, hash: 'h1' },
    { id: 2, hash: 'h2' },
    { id: 3, hash: 'big' },
    { id: 4, hash: 'missing' },
    { id: 5, hash: '../escape' },
  ];
  const workspace = (n: number) =>
    JSON.stringify({ generated_at: n, workspace: { windows: {} } }, null, 2);
  const file = (hash: string) => path.join(uploadDir, hash, 'workspace.json');
  const write = (hash: string, text: string) => {
    fs.mkdirSync(path.join(uploadDir, hash), { recursive: true });
    fs.writeFileSync(file(hash), text);
  };
  const LIMIT = 200;

  const exec = async (args: string[]) => {
    const lines: string[] = [];
    const options = { ...parseArgs(args) };
    const report = await processAll(
      memoryStore(rows, contents),
      options,
      (line) => lines.push(line),
      LIMIT,
    );
    return { report, lines };
  };

  beforeEach(() => {
    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-snapshots-'));
    contents = new Map();
    write('h1', workspace(1));
    write('h2', workspace(2));
    write('big', JSON.stringify({ workspace: { pad: 'x'.repeat(LIMIT) } }));
  });

  afterEach(() => fs.rmSync(uploadDir, { recursive: true, force: true }));

  const args = (...more: string[]) => ['--upload-dir', uploadDir, ...more];

  it('parses options', () => {
    expect(parseArgs([]).apply).toBe(false);
    expect(parseArgs(['--delete-files']).mode).toBe('delete-files');
    expect(() => parseArgs(['--dry-run', '--apply'])).toThrow();
    expect(() => parseArgs(['--delete-files', '--restore-files'])).toThrow();
    expect(() => parseArgs(['--only', 'x'])).toThrow();
    expect(() => parseArgs(['--nope'])).toThrow();
  });

  it('dry run lists each snapshot with its size, flags the large one, writes nothing', async () => {
    const { report, lines } = await exec(args());
    expect(contents.size).toBe(0);
    expect(report.changed).toBe(2);
    expect(report.skipped).toEqual({
      'over the size limit': 1,
      'file missing': 1,
      'invalid hash': 1,
    });
    expect(lines.find((l) => l.includes('h1/workspace.json'))).toMatch(
      /MB, would copy/,
    );
    expect(lines.find((l) => l.includes('big/'))).toMatch(/OVER/);
  });

  it('copies the files as they are, then a second run changes nothing', async () => {
    const first = await exec(args('--apply'));
    expect(first.report.changed).toBe(2);
    expect(contents.get(1)).toBe(workspace(1));
    expect(contents.has(3)).toBe(false);
    expect(fs.existsSync(file('h1'))).toBe(true);

    const second = await exec(args('--apply'));
    expect(second.report.changed).toBe(0);
    expect(second.report.unchanged).toBe(2);
  });

  it('deletes only files identical to their database copy', async () => {
    await exec(args('--apply'));
    write('h2', workspace(99));

    const dry = await exec(args('--delete-files'));
    expect(dry.report.changed).toBe(1);
    expect(fs.existsSync(file('h1'))).toBe(true);

    const { report } = await exec(args('--delete-files', '--apply'));
    expect(report.changed).toBe(1);
    expect(fs.existsSync(path.join(uploadDir, 'h1'))).toBe(false);
    expect(fs.existsSync(file('h2'))).toBe(true);
    expect(fs.existsSync(file('big'))).toBe(true);
    expect(report.skipped).toMatchObject({
      'file differs from the database': 1,
      'not in the database yet': 2,
    });
  });

  it('keeps a folder that holds other files', async () => {
    await exec(args('--apply'));
    fs.writeFileSync(path.join(uploadDir, 'h1', 'other.txt'), 'x');
    await exec(args('--delete-files', '--apply'));
    expect(fs.existsSync(file('h1'))).toBe(false);
    expect(fs.existsSync(path.join(uploadDir, 'h1', 'other.txt'))).toBe(true);
  });

  it('restores the files of snapshots only in the database', async () => {
    await exec(args('--apply'));
    await exec(args('--delete-files', '--apply'));
    expect(fs.existsSync(file('h1'))).toBe(false);

    const { report } = await exec(args('--restore-files', '--apply'));
    expect(report.changed).toBe(2);
    expect(fs.readFileSync(file('h1'), 'utf8')).toBe(workspace(1));
    const again = await exec(args('--restore-files', '--apply'));
    expect(again.report.changed).toBe(0);
  });

  it('run: usage error gives 2, a run closes the store', async () => {
    const lines: string[] = [];
    expect(await run(['--bad'], jest.fn(), (l) => lines.push(l))).toBe(2);
    const store = memoryStore([], new Map());
    store.close = jest.fn(async () => undefined);
    expect(
      await run(
        args(),
        async () => store,
        () => undefined,
      ),
    ).toBe(0);
    expect(store.close).toHaveBeenCalled();
  });
});
