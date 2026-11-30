import { DataSource } from 'typeorm';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import * as sharp from 'sharp';
import { run, sqlStore } from '../src/manifest-image-services/cli';

/**
 * The manifest image service command against a real MariaDB, and
 * optionally a real Cantaloupe for --check-server:
 *
 *   E2E_DB_DATABASE=mmu_e2e [E2E_IIIF_URL=http://localhost:8194
 *   E2E_UPLOAD_DIR=<folder Cantaloupe serves>] npm run test:e2e -- manifest-image-services
 *
 * The schema of that database is dropped and recreated. Without
 * E2E_DB_DATABASE the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const IIIF_URL = process.env.E2E_IIIF_URL;
const describeDb = DATABASE ? describe : describe.skip;
const itWithServer = IIIF_URL && process.env.E2E_UPLOAD_DIR ? it : it.skip;

describeDb('manifest image services command (e2e, real DB)', () => {
  const CADDY = 'http://files.example.org';
  const IIIF = IIIF_URL ?? 'http://iiif.example.org';
  const manifestUrl = `${CADDY}/hc/created.json`;
  let db: DataSource;
  let upload: string;
  let backup: string;
  let lines: string[];
  let original: Buffer;

  const created = {
    '@context': 'https://iiif.io/api/presentation/3/context.json',
    id: `${manifestUrl}/`,
    type: 'Manifest',
    label: { en: ['Created'] },
    items: [
      {
        id: `${manifestUrl}/canvas/1`,
        type: 'Canvas',
        width: 40,
        height: 30,
        items: [
          {
            id: `${manifestUrl}/canvas/1/annotation-page/1`,
            type: 'AnnotationPage',
            items: [
              {
                id: `${manifestUrl}/canvas/1/annotation/1`,
                type: 'Annotation',
                motivation: 'painting',
                target: `${manifestUrl}/canvas/1`,
                body: {
                  id: `${CADDY}/h1/photo%20one.jpg`,
                  type: 'Image',
                  format: 'Image/image/jpeg',
                  width: 40,
                  height: 30,
                },
              },
            ],
          },
        ],
      },
    ],
  };
  const workspace = () => ({
    windows: { w1: { manifestId: manifestUrl } },
    manifests: { [manifestUrl]: { id: manifestUrl, json: created } },
  });

  const exec = (...args: string[]) =>
    run(
      [
        ...args,
        '--upload-dir',
        upload,
        '--backup-dir',
        backup,
        '--image-server-url',
        IIIF,
      ],
      async () => ({ store: sqlStore(db), close: async () => undefined }),
      (line) => lines.push(line),
    );
  const projectRow = async () =>
    (
      await db.query(
        'SELECT userWorkspace, updated_at FROM project WHERE id = 1',
      )
    )[0];
  const parse = (value: unknown) =>
    typeof value === 'string' ? JSON.parse(value) : value;

  beforeAll(async () => {
    db = new DataSource({
      type: 'mariadb',
      host: process.env.DB_HOST ?? 'db',
      port: Number(process.env.E2E_DB_PORT ?? process.env.DB_PORT ?? 3306),
      username: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: DATABASE,
      entities: [join(__dirname, '../src/**/*.entity.ts')],
      synchronize: true,
      dropSchema: true,
    });
    await db.initialize();
  });

  afterAll(async () => {
    await db?.destroy();
  });

  beforeEach(async () => {
    lines = [];
    const base =
      process.env.E2E_UPLOAD_DIR ?? mkdtempSync(join(tmpdir(), 'mmu-c4-'));
    upload = base;
    backup = mkdtempSync(join(tmpdir(), 'mmu-c4-backup-'));
    mkdirSync(join(upload, 'h1'), { recursive: true });
    mkdirSync(join(upload, 'hc'), { recursive: true });
    await sharp({
      create: { width: 40, height: 30, channels: 3, background: '#808080' },
    })
      .jpeg()
      .toFile(join(upload, 'h1/photo one.jpg'));
    writeFileSync(join(upload, 'hc/created.json'), JSON.stringify(created));
    original = readFileSync(join(upload, 'hc/created.json'));
    process.env.CADDY_URL = CADDY;

    await db.query('DELETE FROM snapshot');
    await db.query('DELETE FROM project');
    await db.query('DELETE FROM manifest');
    await db.query(
      `INSERT INTO manifest (id, origin, hash, path, title, description, idCreator, url)
       VALUES (1, 'create', 'hc', 'created.json', 'Created', '', 1, NULL),
              (2, 'link', NULL, NULL, 'Linked', '', 1, 'https://remote.example.com/m.json')`,
    );
    await db.query(
      `INSERT INTO project (id, title, ownerId, userWorkspace, updated_at)
       VALUES (1, 'P', 1, ?, '2020-01-02 03:04:05.123456')`,
      [JSON.stringify(workspace())],
    );
  });

  it('migrates the file and the project copy, keeps the modification date, and rolls back', async () => {
    const before = await projectRow();
    expect(await exec('--dry-run')).toBe(0);
    expect(readFileSync(join(upload, 'hc/created.json')).equals(original)).toBe(
      true,
    );
    expect(parse((await projectRow()).userWorkspace)).toEqual(workspace());

    expect(await exec('--apply', '-v')).toBe(0);
    const migrated = JSON.parse(
      readFileSync(join(upload, 'hc/created.json'), 'utf8'),
    );
    const body = migrated.items[0].items[0].items[0].body;
    expect(body.format).toBe('image/jpeg');
    expect(body.service).toEqual([
      {
        id: `${IIIF}/iiif/3/h1~photo%20one.jpg`,
        type: 'ImageService3',
        profile: 'level2',
      },
    ]);
    const after = await projectRow();
    expect(parse(after.userWorkspace).manifests[manifestUrl].json).toEqual(
      migrated,
    );
    expect(parse(after.userWorkspace).windows).toEqual(workspace().windows);
    expect(new Date(after.updated_at).getTime()).toBe(
      new Date(before.updated_at).getTime(),
    );
    expect(lines.join('\n')).toContain('Manifest files: scanned 2, changed 1');

    // Idempotent.
    lines = [];
    expect(await exec('--apply')).toBe(0);
    expect(lines.join('\n')).toContain('changed 0, unchanged 1');

    lines = [];
    expect(await exec('--rollback', '--apply')).toBe(0);
    expect(readFileSync(join(upload, 'hc/created.json')).equals(original)).toBe(
      true,
    );
    const restored = await projectRow();
    expect(parse(restored.userWorkspace)).toEqual(workspace());
    expect(new Date(restored.updated_at).getTime()).toBe(
      new Date(before.updated_at).getTime(),
    );
  });

  itWithServer('checks the real image server before writing', async () => {
    expect(await exec('--apply', '--check-server')).toBe(0);
    expect(lines.join('\n')).toContain('Image server check passed');
    lines = [];
    expect(await exec('--rollback', '--apply')).toBe(0);
  });

  it('writes nothing when the image server does not answer', async () => {
    const code = await run(
      [
        '--apply',
        '--upload-dir',
        upload,
        '--backup-dir',
        backup,
        '--image-server-url',
        'http://127.0.0.1:9',
        '--check-server',
      ],
      async () => ({ store: sqlStore(db), close: async () => undefined }),
      (line) => lines.push(line),
    );
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('Image server check failed');
    expect(readFileSync(join(upload, 'hc/created.json')).equals(original)).toBe(
      true,
    );
    expect(parse((await projectRow()).userWorkspace)).toEqual(workspace());
  });
});
