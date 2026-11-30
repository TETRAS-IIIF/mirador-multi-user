import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import * as sharp from 'sharp';
import {
  ManifestRow,
  migrateManifests,
  MigrationAborted,
  MigrationOptions,
  MigrationStore,
  rollbackManifests,
} from './migrate';

const CADDY = 'https://files.example.org';
const OLD_CADDY = 'http://old-files.example.org';
const IIIF = 'https://iiif.example.org';

/** Store backed by plain objects, copying workspaces as the database does. */
function memoryStore(
  rows: ManifestRow[],
  projects: Record<number, any>,
  snapshots: { id: number; hash: string }[] = [],
): MigrationStore {
  return {
    manifests: async () => rows,
    snapshots: async () => snapshots,
    projectIds: async () => Object.keys(projects).map(Number),
    updateProjectWorkspace: async (id, change) => {
      if (!(id in projects)) return false;
      const next = await change(JSON.parse(JSON.stringify(projects[id])));
      if (next !== undefined) projects[id] = JSON.parse(JSON.stringify(next));
      return true;
    },
  };
}

/** Manifest as older MMU versions created it (one line, fake thumbnail). */
const createdManifest = (base: string) => ({
  '@context': 'https://iiif.io/api/presentation/3/context.json',
  id: `${base}/hc/my-manifest.json/`,
  type: 'Manifest',
  label: { en: ['My manifest'] },
  thumbnail: {
    '@id': `${base}/h1/photo%20one.jpg`,
    service: {
      '@context': `${base}/h1/photo%20one.jpg`,
      '@id': `${base}/h1/photo%20one.jpg`,
      profile: `${base}/h1/photo%20one.jpg`,
    },
  },
  items: [
    canvas(base, 1, {
      id: `${base}/h1/photo%20one.jpg`,
      type: 'Image',
      format: 'Image/image/jpeg',
      height: 30,
      width: 40,
    }),
    canvas(base, 2, {
      id: `${base}/h1/pic.png`,
      type: 'Image',
      format: 'Image/image/png',
    }),
    canvas(base, 3, {
      id: `${base}/h1/pic.webp`,
      type: 'Image',
      format: 'Image/image/webp',
      height: 10,
      width: 20,
    }),
    canvas(base, 4, {
      id: 'https://elsewhere.example.com/image.jpg',
      type: 'Image',
      format: 'image/jpeg',
      height: 10,
      width: 20,
    }),
  ],
});

function canvas(base: string, n: number, body: any) {
  const id = `${base}/hc/my-manifest.json/canvas/${n}`;
  return {
    id,
    type: 'Canvas',
    height: body.height ?? 10,
    width: body.width ?? 20,
    label: { en: [`Canvas ${n}`] },
    items: [
      {
        id: `${id}/annotation-page/1`,
        type: 'AnnotationPage',
        items: [
          {
            id: `${id}/annotation/1`,
            type: 'Annotation',
            motivation: 'painting',
            target: id,
            body,
          },
        ],
      },
    ],
  };
}

/** An uploaded IIIF 3 manifest, using an older file server URL and layers. */
const uploadedV3 = {
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: 'https://somewhere.example.com/manifest.json',
  type: 'Manifest',
  label: { en: ['Uploaded'] },
  items: [
    {
      id: 'https://somewhere.example.com/canvas/1',
      type: 'Canvas',
      height: 30,
      width: 40,
      items: [
        {
          id: 'https://somewhere.example.com/page/1',
          type: 'AnnotationPage',
          items: [
            {
              id: 'https://somewhere.example.com/anno/1',
              type: 'Annotation',
              motivation: 'painting',
              target: 'https://somewhere.example.com/canvas/1',
              body: {
                type: 'Choice',
                items: [
                  {
                    id: `${OLD_CADDY}/h1/photo%20one.jpg`,
                    type: 'Image',
                    format: 'image/jpeg',
                  },
                  {
                    id: `${OLD_CADDY}/h1/pic.png`,
                    type: 'Image',
                    format: 'image/png',
                    width: 20,
                    height: 10,
                  },
                ],
              },
            },
          ],
        },
      ],
    },
  ],
};

/** An uploaded IIIF 2 manifest. */
const uploadedV2 = {
  '@context': 'http://iiif.io/api/presentation/2/context.json',
  '@id': 'https://somewhere.example.com/v2/manifest.json',
  '@type': 'sc:Manifest',
  label: 'Uploaded v2',
  sequences: [
    {
      '@type': 'sc:Sequence',
      canvases: [
        {
          '@id': 'https://somewhere.example.com/v2/canvas/1',
          '@type': 'sc:Canvas',
          height: 30,
          width: 40,
          images: [
            {
              '@id': 'https://somewhere.example.com/v2/anno/1',
              '@type': 'oa:Annotation',
              motivation: 'sc:painting',
              on: 'https://somewhere.example.com/v2/canvas/1',
              resource: {
                '@id': `${CADDY}/h1/photo%20one.jpg`,
                '@type': 'dctypes:Image',
                format: 'image/jpeg',
              },
            },
          ],
        },
      ],
    },
  ],
};

describe('manifest image service migration', () => {
  let root: string;
  let upload: string;
  let backup: string;
  let lines: string[];
  let rows: ManifestRow[];
  let projects: Record<number, any>;
  let originals: Record<string, Buffer>;
  const files = {
    created: 'hc/my-manifest.json',
    v3: 'hu3/manifest.json',
    v2: 'hu2/v2 manifest.json',
    snapshot: 'hs/workspace.json',
  };
  const read = (relative: string) => readFileSync(join(upload, relative));
  const readJson = (relative: string) => JSON.parse(read(relative).toString());

  const options = (
    extra: Partial<MigrationOptions> = {},
  ): MigrationOptions => ({
    uploadRoot: upload,
    backupRoot: backup,
    fileBaseUrls: [CADDY, OLD_CADDY],
    imageServerUrl: IIIF,
    apply: true,
    verbose: true,
    log: (line) => lines.push(line),
    ...extra,
  });
  const store = () => memoryStore(rows, projects, [{ id: 1, hash: 'hs' }]);

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'mmu-iiif-migration-'));
    upload = join(root, 'upload');
    backup = join(root, 'backup');
    lines = [];
    for (const dir of ['h1', 'hc', 'hu3', 'hu2', 'hs']) {
      mkdirSync(join(upload, dir), { recursive: true });
    }
    const pixels = (width: number, height: number) =>
      sharp({
        create: { width, height, channels: 3, background: '#808080' },
      });
    await pixels(40, 30).jpeg().toFile(join(upload, 'h1/photo one.jpg'));
    await pixels(20, 10).png().toFile(join(upload, 'h1/pic.png'));
    await pixels(20, 10).webp().toFile(join(upload, 'h1/pic.webp'));

    const created = createdManifest(CADDY);
    writeFileSync(join(upload, files.created), JSON.stringify(created));
    writeFileSync(
      join(upload, files.v3),
      `${JSON.stringify(uploadedV3, null, 2)}\n`,
    );
    writeFileSync(join(upload, files.v2), JSON.stringify(uploadedV2, null, 4));
    const createdUrl = `${CADDY}/hc/my-manifest.json`;
    writeFileSync(
      join(upload, files.snapshot),
      JSON.stringify(
        {
          generated_at: 1,
          workspace: {
            manifests: {
              [createdUrl]: { id: createdUrl, json: created, error: null },
            },
          },
        },
        null,
        2,
      ),
    );
    originals = Object.fromEntries(
      Object.values(files).map((f) => [f, read(f)]),
    );
    rows = [
      { id: 1, origin: 'create', hash: 'hc', path: 'my-manifest.json' },
      { id: 2, origin: 'upload', hash: 'hu3', path: 'manifest.json' },
      { id: 3, origin: 'upload', hash: 'hu2', path: 'v2 manifest.json' },
      { id: 4, origin: 'link', hash: null, path: null },
      { id: 5, origin: 'upload', hash: 'gone', path: 'missing.json' },
    ];
    // A remote manifest painting MMU's images: never touched.
    const remote = createdManifest(CADDY);
    projects = {
      10: {
        config: {},
        windows: { w: { manifestId: createdUrl } },
        manifests: {
          [createdUrl]: { id: createdUrl, json: created, isFetching: false },
          'https://remote.example.com/manifest.json': {
            json: remote,
            isFetching: false,
          },
        },
      },
      11: { manifests: {} },
      12: null,
    };
  });

  it('reports without writing anything in a dry run', async () => {
    const before = JSON.stringify(projects);
    const report = await migrateManifests(store(), options({ apply: false }));
    expect(report.manifests).toMatchObject({ scanned: 5, changed: 3 });
    expect(report.projects.changed).toBe(1);
    expect(report.snapshots.changed).toBe(1);
    for (const [file, bytes] of Object.entries(originals)) {
      expect(read(file).equals(bytes)).toBe(true);
    }
    expect(JSON.stringify(projects)).toBe(before);
    expect(existsSync(backup)).toBe(false);
    expect(lines.some((l) => l.includes('would change'))).toBe(true);
  });

  it('adds IIIF 3 services, sizes, formats and a real thumbnail to a manifest created by MMU', async () => {
    const report = await migrateManifests(store(), options());
    expect(report.manifests).toMatchObject({
      scanned: 5,
      changed: 3,
      unchanged: 0,
      errors: 0,
      skipped: { 'external-link': 1, 'file-missing': 1 },
    });
    const json = readJson(files.created);
    const bodies = json.items.map((c: any) => c.items[0].items[0].body);
    expect(bodies[0]).toEqual({
      id: `${CADDY}/h1/photo%20one.jpg`,
      type: 'Image',
      format: 'image/jpeg',
      height: 30,
      width: 40,
      service: [
        {
          id: `${IIIF}/iiif/3/h1~photo%20one.jpg`,
          type: 'ImageService3',
          profile: 'level2',
        },
      ],
    });
    // Size read from the file when the body has none.
    expect(bodies[1]).toMatchObject({
      width: 20,
      height: 10,
      format: 'image/png',
    });
    expect(bodies[1].service[0].id).toBe(`${IIIF}/iiif/3/h1~pic.png`);
    // WebP: no service (Cantaloupe can't read it), format still fixed.
    expect(bodies[2].service).toBeUndefined();
    expect(bodies[2].format).toBe('image/webp');
    // External image: untouched.
    expect(bodies[3]).toEqual(
      createdManifest(CADDY).items[3].items[0].items[0].body,
    );
    expect(json.thumbnail).toEqual([
      {
        id: `${CADDY}/h1/photo%20one.jpg`,
        type: 'Image',
        format: 'image/jpeg',
        service: [
          {
            id: `${IIIF}/iiif/3/h1~photo%20one.jpg`,
            type: 'ImageService3',
            profile: 'level2',
          },
        ],
      },
    ]);
    // Same layout: one line, as written by the backend.
    expect(read(files.created).toString()).not.toContain('\n');
    expect(report.images).toMatchObject({ thumbnailsFixed: 1 });
  });

  it('never changes ids', async () => {
    const ids = (value: any): string[] =>
      value && typeof value === 'object'
        ? Object.entries(value).flatMap(([key, v]) =>
            key === 'service'
              ? []
              : key === 'id' || key === '@id'
                ? [v as string]
                : ids(v),
          )
        : [];
    const before = Object.values(files).map((f) =>
      ids(JSON.parse(originals[f].toString())),
    );
    await migrateManifests(store(), options());
    const after = Object.values(files).map((f) => ids(readJson(f)));
    expect(after).toEqual(before);
  });

  it('migrates an uploaded IIIF 3 manifest on an older file server URL, layers included', async () => {
    await migrateManifests(store(), options());
    const text = read(files.v3).toString();
    expect(text.startsWith('{\n  "@context"')).toBe(true);
    expect(text.endsWith('}\n')).toBe(true);
    const layers = JSON.parse(text).items[0].items[0].items[0].body.items;
    expect(layers[0]).toMatchObject({ width: 40, height: 30 });
    expect(layers[0].service[0].id).toBe(`${IIIF}/iiif/3/h1~photo%20one.jpg`);
    expect(layers[0].id).toBe(`${OLD_CADDY}/h1/photo%20one.jpg`);
    expect(layers[1].service[0].id).toBe(`${IIIF}/iiif/3/h1~pic.png`);
  });

  it('adds an Image API 2 service to a IIIF 2 manifest', async () => {
    await migrateManifests(store(), options());
    const text = read(files.v2).toString();
    expect(text.startsWith('{\n    "@context"')).toBe(true);
    const resource =
      JSON.parse(text).sequences[0].canvases[0].images[0].resource;
    expect(resource).toEqual({
      '@id': `${CADDY}/h1/photo%20one.jpg`,
      '@type': 'dctypes:Image',
      format: 'image/jpeg',
      width: 40,
      height: 30,
      service: {
        '@context': 'http://iiif.io/api/image/2/context.json',
        '@id': `${IIIF}/iiif/2/h1~photo%20one.jpg`,
        profile: 'http://iiif.io/api/image/2/level2.json',
      },
    });
  });

  it('updates the copies in project workspaces and snapshots, not remote manifests', async () => {
    const remoteBefore = JSON.stringify(
      projects[10].manifests['https://remote.example.com/manifest.json'],
    );
    const report = await migrateManifests(store(), options());
    expect(report.projects).toMatchObject({
      scanned: 3,
      changed: 1,
      unchanged: 2,
      errors: 0,
    });
    const url = `${CADDY}/hc/my-manifest.json`;
    expect(projects[10].manifests[url].json).toEqual(readJson(files.created));
    expect(projects[10].windows).toEqual({ w: { manifestId: url } });
    expect(
      JSON.stringify(
        projects[10].manifests['https://remote.example.com/manifest.json'],
      ),
    ).toBe(remoteBefore);
    expect(readJson(files.snapshot).workspace.manifests[url].json).toEqual(
      readJson(files.created),
    );
    expect(read(files.snapshot).toString()).toContain('\n  "generated_at": 1');
  });

  it('is idempotent', async () => {
    await migrateManifests(store(), options());
    const migrated = Object.fromEntries(
      Object.values(files).map((f) => [f, read(f)]),
    );
    const workspace = JSON.stringify(projects);
    lines = [];
    const report = await migrateManifests(store(), options());
    expect(report.manifests).toMatchObject({ changed: 0, unchanged: 3 });
    expect(report.projects.changed).toBe(0);
    expect(report.snapshots.changed).toBe(0);
    expect(report.images.servicesAdded).toBe(0);
    for (const [file, bytes] of Object.entries(migrated)) {
      expect(read(file).equals(bytes)).toBe(true);
    }
    expect(JSON.stringify(projects)).toBe(workspace);
  });

  it('only touches the manifests given with --only', async () => {
    const report = await migrateManifests(
      store(),
      options({ only: new Set([3]) }),
    );
    expect(report.manifests).toMatchObject({ scanned: 1, changed: 1 });
    expect(read(files.created).equals(originals[files.created])).toBe(true);
    expect(read(files.v2).equals(originals[files.v2])).toBe(false);
    expect(report.projects.changed).toBe(0);
    await expect(
      migrateManifests(store(), options({ only: new Set([99]) })),
    ).rejects.toThrow(MigrationAborted);
  });

  it('writes nothing when the image server check fails', async () => {
    const checkServer = jest.fn().mockRejectedValue(new Error('503'));
    await expect(
      migrateManifests(store(), options({ checkServer })),
    ).rejects.toThrow('Image server check failed');
    expect(checkServer).toHaveBeenCalledTimes(1);
    for (const [file, bytes] of Object.entries(originals)) {
      expect(read(file).equals(bytes)).toBe(true);
    }
    expect(existsSync(join(backup, 'files'))).toBe(false);
  });

  it('checks the image server once, with a served image and its size', async () => {
    const checkServer = jest.fn().mockResolvedValue(undefined);
    await migrateManifests(store(), options({ checkServer }));
    expect(checkServer).toHaveBeenCalledTimes(1);
    expect(checkServer.mock.calls[0][0]).toMatchObject({
      ok: true,
      hash: 'h1',
      fileName: 'photo one.jpg',
      width: 40,
      height: 30,
    });
  });

  it('rolls back to the exact bytes and workspaces, then is a no-op', async () => {
    const workspaces = JSON.stringify(projects);
    await migrateManifests(store(), options());
    // A second run keeps the first backup.
    await migrateManifests(store(), options());

    const preview = await rollbackManifests(store(), options({ apply: false }));
    expect(preview.files.changed).toBe(4);
    expect(read(files.created).equals(originals[files.created])).toBe(false);

    const report = await rollbackManifests(store(), options());
    expect(report.files).toMatchObject({ scanned: 4, changed: 4, errors: 0 });
    expect(report.projects).toMatchObject({
      scanned: 1,
      changed: 1,
      errors: 0,
    });
    for (const [file, bytes] of Object.entries(originals)) {
      expect(read(file).equals(bytes)).toBe(true);
    }
    expect(JSON.stringify(projects)).toBe(workspaces);

    const again = await rollbackManifests(store(), options());
    expect(again.files.scanned).toBe(0);
    expect(again.projects.scanned).toBe(0);
  });

  it('leaves alone on rollback what changed since the migration', async () => {
    await migrateManifests(store(), options());
    const edited = readJson(files.created);
    edited.label = { en: ['Edited after the migration'] };
    writeFileSync(join(upload, files.created), JSON.stringify(edited));
    const url = `${CADDY}/hc/my-manifest.json`;
    projects[10].manifests[url].json.label = { en: ['Edited'] };

    const report = await rollbackManifests(store(), options());
    expect(report.files.errors).toBe(1);
    expect(report.projects.errors).toBe(1);
    expect(readJson(files.created).label).toEqual({
      en: ['Edited after the migration'],
    });
    expect(projects[10].manifests[url].json.label).toEqual({ en: ['Edited'] });
    // The other files are restored; the original stays in the backup.
    expect(read(files.v2).equals(originals[files.v2])).toBe(true);
    expect(
      readFileSync(join(backup, 'files', files.created)).equals(
        originals[files.created],
      ),
    ).toBe(true);
  });

  it('counts an unreadable manifest as an error and goes on', async () => {
    writeFileSync(join(upload, files.v3), '{ not json');
    const report = await migrateManifests(store(), options());
    expect(report.manifests).toMatchObject({ errors: 1, changed: 2 });
    expect(lines.some((l) => l.startsWith('ERROR manifest 2'))).toBe(true);
  });
});
