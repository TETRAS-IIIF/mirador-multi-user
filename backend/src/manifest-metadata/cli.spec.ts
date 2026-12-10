import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ManifestMetadataRow, parseArgs, run } from './cli';

const last = (lines: string[]) => lines[lines.length - 1];

describe('manifests:write-metadata command', () => {
  let root: string;
  let uploadDir: string;
  let backupDir: string;
  const fields = [{ term: 'title', label: 'Title' }];
  const manifest = {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: 'https://files.example.org/h1/m.json',
    type: 'Manifest',
    label: { en: ['M'] },
    items: [],
  };
  const original = `${JSON.stringify(manifest, null, 2)}\n`;
  const rows: ManifestMetadataRow[] = [
    {
      id: 1,
      origin: 'upload',
      hash: 'h1',
      path: 'm.json',
      metadata: { title: 'Codex' },
      fields,
    },
    {
      id: 2,
      origin: 'link',
      hash: null,
      path: 'https://elsewhere.example.org/m.json',
      metadata: { title: 'Linked' },
      fields,
    },
  ];
  const store = () =>
    jest.fn(async () => ({
      rows: async () => rows,
      close: async () => undefined,
    }));
  const file = () => path.join(uploadDir, 'h1', 'm.json');
  const runWith = async (args: string[]) => {
    const lines: string[] = [];
    const code = await run(
      [...args, '--upload-dir', uploadDir, '--backup-dir', backupDir],
      store(),
      (line) => lines.push(line),
    );
    return { code, lines };
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-write-metadata-'));
    uploadDir = path.join(root, 'upload');
    backupDir = path.join(root, 'backup');
    fs.mkdirSync(path.join(uploadDir, 'h1'), { recursive: true });
    fs.writeFileSync(file(), original);
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('parses its options; dry run by default', () => {
    expect(parseArgs([])).toMatchObject({ apply: false, rollback: false });
    expect(parseArgs(['--apply', '--only', '4', '-v'])).toMatchObject({
      apply: true,
      only: [4],
      verbose: true,
    });
    expect(() => parseArgs(['--dry-run', '--apply'])).toThrow();
    expect(() => parseArgs(['--only', 'x'])).toThrow();
    expect(() => parseArgs(['--nope'])).toThrow('Unknown option');
  });

  it('writes nothing in a dry run', async () => {
    const { code, lines } = await runWith([]);
    expect(code).toBe(0);
    expect(fs.readFileSync(file(), 'utf8')).toBe(original);
    expect(lines).toContain('would write manifest 1');
    expect(last(lines)).toContain('changed 1');
    expect(last(lines)).toContain('linked 1');
  });

  it('writes, is idempotent, and rolls back', async () => {
    expect((await runWith(['--apply'])).code).toBe(0);
    expect(JSON.parse(fs.readFileSync(file(), 'utf8')).metadata).toEqual([
      { label: { none: ['Title'] }, value: { none: ['Codex'] } },
    ]);

    const again = await runWith(['--apply']);
    expect(last(again.lines)).toContain('changed 0, unchanged 1');

    const dryRollback = await runWith(['--rollback']);
    expect(dryRollback.lines).toContain('would restore h1/m.json');
    expect(fs.readFileSync(file(), 'utf8')).not.toBe(original);

    expect((await runWith(['--rollback', '--apply'])).code).toBe(0);
    expect(fs.readFileSync(file(), 'utf8')).toBe(original);
  });

  it('does not roll back a file saved since', async () => {
    await runWith(['--apply']);
    fs.writeFileSync(file(), '{"changed": true}');
    const { code, lines } = await runWith(['--rollback', '--apply']);
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('changed since the run');
    expect(fs.readFileSync(file(), 'utf8')).toBe('{"changed": true}');
  });

  it('only touches the manifests asked for', async () => {
    const { lines } = await runWith(['--apply', '--only', '2']);
    expect(last(lines)).toContain('scanned 1, changed 0');
    expect(fs.readFileSync(file(), 'utf8')).toBe(original);
  });
});
