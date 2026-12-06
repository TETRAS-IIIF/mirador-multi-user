/***********************************************************
 * Adds IIIF image services to the manifests MMU hosts, and undoes it.
 *
 * Three places hold manifest JSON:
 * - the manifest files, `<upload>/<hash>/<path>` (uploaded or created in
 *   MMU; linked manifests are remote and never touched);
 * - the project workspaces (`project.userWorkspace`, a Mirador state):
 *   Mirador keeps a copy of each manifest it loaded in `manifests[url].json`
 *   and uses that copy when the project opens, without fetching the file;
 * - the snapshot files, `<upload>/<hash>/workspace.json`, same copies.
 *
 * Each is backed up before it changes, in `<backup>/files/<hash>/<file>`
 * (with the SHA-256 of the migrated file next to it) and
 * `<backup>/projects/<id>.json` (each changed manifest copy, before and
 * after). A rollback only restores what still is as the migration left it.
 **********************************************************/
import { promises as fsp } from 'fs';
import { isDeepStrictEqual } from 'util';
import { imageServiceId } from '../utils/upload-urls';
import { imageFileSize } from '../utils/uploaded-image';
import {
  backupOnce,
  exists,
  formatJson,
  insideRoot,
  jsonStyle,
  listFiles,
  parseJson,
  sha256,
  writeFileAtomic,
} from './files';
import {
  addImageServices,
  hasChanges,
  ImageResolution,
  imageUrls,
  ManifestChanges,
  presentationVersion,
  uploadLocation,
} from './transform';

/** A row of the `manifest` table. */
export interface ManifestRow {
  id: number;
  origin: string;
  hash: string | null;
  path: string | null;
}

/** Database access the migration needs. */
export interface MigrationStore {
  manifests(): Promise<ManifestRow[]>;
  snapshots(): Promise<{ id: number; hash: string | null }[]>;
  projectIds(): Promise<number[]>;
  /**
   * Runs `change` on the workspace of a project, the row being locked, and
   * saves the workspace it returns (nothing when it returns undefined).
   * False when the project does not exist.
   */
  updateProjectWorkspace(
    id: number,
    change: (workspace: any) => Promise<any | undefined>,
  ): Promise<boolean>;
}

export interface MigrationOptions {
  /** Folder Caddy serves (UPLOAD_FOLDER). */
  uploadRoot: string;
  /** Where backups go; must not be served publicly. */
  backupRoot: string;
  /** Base URLs of the file server, current CADDY_URL first, then older ones. */
  fileBaseUrls: string[];
  /** Public base URL of the image server (IIIF_IMAGE_SERVER_URL). */
  imageServerUrl: string;
  /** Write changes; otherwise only report them. */
  apply: boolean;
  /** Only these manifest ids. */
  only?: Set<number>;
  verbose: boolean;
  log: (line: string) => void;
  /** Checks the image server serves one image; throws when it does not. */
  checkServer?: (image: ImageResolution) => Promise<void>;
  /** Also update project workspaces and snapshots (default true). */
  workspaces?: boolean;
}

export interface Counter {
  scanned: number;
  changed: number;
  unchanged: number;
  skipped: Record<string, number>;
  errors: number;
}

export interface MigrationReport {
  manifests: Counter;
  projects: Counter;
  snapshots: Counter;
  images: {
    servicesAdded: number;
    sizesSet: number;
    formatsFixed: number;
    thumbnailsFixed: number;
    skipped: Record<string, number>;
  };
}

/** Error that stops the whole run before anything more is written. */
export class MigrationAborted extends Error {}

const counter = (): Counter => ({
  scanned: 0,
  changed: 0,
  unchanged: 0,
  skipped: {},
  errors: 0,
});

const bump = (counts: Record<string, number>, key: string, by = 1) => {
  counts[key] = (counts[key] ?? 0) + by;
};

export const MIGRATED_SHA_SUFFIX = '.migrated.sha256';

/** Hosted manifests: uploaded or created in MMU, with a file. */
const isHosted = (row: ManifestRow) =>
  (row.origin === 'upload' || row.origin === 'create') &&
  !!row.hash &&
  !!row.path;

/** URLs a workspace may use as key for a hosted manifest. */
function manifestUrls(rows: ManifestRow[], baseUrls: string[]): Set<string> {
  const urls = new Set<string>();
  for (const row of rows) {
    for (const base of baseUrls) {
      urls.add(`${base}/${row.hash}/${row.path}`);
      urls.add(`${base}/${row.hash}/${encodeURIComponent(row.path)}`);
    }
  }
  return urls;
}

/** The Mirador `manifests` map of a project workspace or snapshot file. */
function workspaceManifests(document: any): Record<string, any> | null {
  const map = document?.manifests ?? document?.workspace?.manifests;
  return map && typeof map === 'object' && !Array.isArray(map) ? map : null;
}

function summary(changes: ManifestChanges): string {
  const parts = [
    changes.servicesAdded && `${changes.servicesAdded} service(s) added`,
    changes.sizesSet && `${changes.sizesSet} size(s) set`,
    changes.formatsFixed && `${changes.formatsFixed} format(s) fixed`,
    changes.thumbnailFixed && 'thumbnail fixed',
    ...Object.entries(changes.skipped).map(
      ([reason, n]) => `${n} image(s) ${reason}`,
    ),
  ].filter(Boolean);
  return parts.join(', ') || 'no image';
}

export async function migrateManifests(
  store: MigrationStore,
  options: MigrationOptions,
): Promise<MigrationReport> {
  const { uploadRoot, backupRoot, fileBaseUrls, imageServerUrl, apply, log } =
    options;
  const report: MigrationReport = {
    manifests: counter(),
    projects: counter(),
    snapshots: counter(),
    images: {
      servicesAdded: 0,
      sizesSet: 0,
      formatsFixed: 0,
      thumbnailsFixed: 0,
      skipped: {},
    },
  };
  const verbose = (line: string) => options.verbose && log(line);

  const resolutions = new Map<string, Promise<ImageResolution>>();
  const resolveUrl = (url: string): Promise<ImageResolution> => {
    if (!resolutions.has(url)) resolutions.set(url, readImage(url));
    return resolutions.get(url);
  };
  const readImage = async (url: string): Promise<ImageResolution> => {
    const location = uploadLocation(url, fileBaseUrls);
    if (!location) return { ok: false, reason: 'external-image' };
    const { hash, fileName } = location;
    if (fileName.includes('~')) {
      return { ok: false, reason: 'name-with-tilde', hash, fileName };
    }
    if (!imageServiceId(hash, fileName, 3, imageServerUrl)) {
      return { ok: false, reason: 'unsupported-format', hash, fileName };
    }
    let absolute: string;
    try {
      absolute = insideRoot(uploadRoot, `${hash}/${fileName}`);
    } catch {
      return { ok: false, reason: 'external-image' };
    }
    if (!(await exists(absolute))) {
      return { ok: false, reason: 'file-missing', hash, fileName };
    }
    try {
      const size = await imageFileSize(absolute);
      return size
        ? { ok: true, hash, fileName, ...size }
        : { ok: false, reason: 'file-unreadable', hash, fileName };
    } catch {
      return { ok: false, reason: 'file-unreadable', hash, fileName };
    }
  };

  let serverChecked = !options.checkServer;
  /** Adds services to one manifest JSON, in place. */
  const migrateJson = async (json: any): Promise<ManifestChanges> => {
    const known = new Map<string, ImageResolution>();
    for (const url of imageUrls(json)) known.set(url, await resolveUrl(url));
    const changes = addImageServices(
      json,
      (url) => known.get(url),
      imageServerUrl,
    );
    if (changes.servicesAdded > 0 && !serverChecked) {
      const image = [...known.values()].find((r) => r.ok);
      if (image?.ok) {
        try {
          await options.checkServer(image);
        } catch (error) {
          throw new MigrationAborted(
            `Image server check failed, nothing written: ${error.message}`,
          );
        }
        serverChecked = true;
        log(`Image server check passed (${image.hash}/${image.fileName}).`);
      }
    }
    return changes;
  };
  const countImages = (changes: ManifestChanges) => {
    report.images.servicesAdded += changes.servicesAdded;
    report.images.sizesSet += changes.sizesSet;
    report.images.formatsFixed += changes.formatsFixed;
    if (changes.thumbnailFixed) report.images.thumbnailsFixed += 1;
    for (const [reason, n] of Object.entries(changes.skipped)) {
      bump(report.images.skipped, reason, n);
    }
  };

  /** Backs up a file of the upload folder, then writes its new content. */
  const writeMigrated = async (
    absolute: string,
    relative: string,
    text: string,
  ) => {
    const backup = insideRoot(`${backupRoot}/files`, relative);
    await backupOnce(absolute, backup);
    await writeFileAtomic(absolute, text);
    await writeFileAtomic(
      `${backup}${MIGRATED_SHA_SUFFIX}`,
      `${sha256(text)}\n`,
    );
  };

  /** Adds services to the hosted manifests of a Mirador `manifests` map. */
  const migrateWorkspace = async (
    map: Record<string, any>,
    hostedUrls: Set<string>,
  ) => {
    const entries: Record<string, { before: any; after: any }> = {};
    for (const [url, entry] of Object.entries(map)) {
      if (
        !hostedUrls.has(url) ||
        !entry?.json ||
        typeof entry.json !== 'object'
      ) {
        continue;
      }
      const before = structuredClone(entry.json);
      const changes = await migrateJson(entry.json);
      if (hasChanges(changes)) entries[url] = { before, after: entry.json };
    }
    return entries;
  };

  const rows = (await store.manifests()).sort((a, b) => a.id - b.id);
  if (options.only) {
    const unknown = [...options.only].filter(
      (id) => !rows.some((row) => row.id === id),
    );
    if (unknown.length) {
      throw new MigrationAborted(
        `Unknown manifest id(s): ${unknown.join(', ')}`,
      );
    }
  }
  const selected = rows.filter(
    (row) => !options.only || options.only.has(row.id),
  );

  // 1. Manifest files.
  for (const row of selected) {
    const counts = report.manifests;
    counts.scanned += 1;
    const label = `manifest ${row.id} (${row.origin})`;
    if (!isHosted(row)) {
      const reason = row.origin === 'link' ? 'external-link' : 'no-file';
      bump(counts.skipped, reason);
      verbose(`${label}: skipped, ${reason}`);
      continue;
    }
    const relative = `${row.hash}/${row.path}`;
    try {
      const absolute = insideRoot(uploadRoot, relative);
      let text: string;
      try {
        text = await fsp.readFile(absolute, 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        bump(counts.skipped, 'file-missing');
        verbose(`${label} ${relative}: skipped, file-missing`);
        continue;
      }
      const json = parseJson(text);
      const version = presentationVersion(json);
      if (!version) {
        bump(counts.skipped, 'unknown-iiif-version');
        verbose(`${label} ${relative}: skipped, unknown-iiif-version`);
        continue;
      }
      const changes = await migrateJson(json);
      countImages(changes);
      if (!hasChanges(changes)) {
        counts.unchanged += 1;
        verbose(
          `${label} ${relative}: unchanged, IIIF ${version}, ${summary(changes)}`,
        );
        continue;
      }
      counts.changed += 1;
      if (apply)
        await writeMigrated(
          absolute,
          relative,
          formatJson(json, jsonStyle(text)),
        );
      verbose(
        `${label} ${relative}: ${apply ? 'changed' : 'would change'}, IIIF ${version}, ${summary(changes)}`,
      );
    } catch (error) {
      if (error instanceof MigrationAborted) throw error;
      counts.errors += 1;
      log(`ERROR ${label} ${relative}: ${error.message}`);
    }
  }

  if (options.workspaces === false) return report;
  const hostedUrls = manifestUrls(selected.filter(isHosted), fileBaseUrls);

  // 2. Project workspaces (database).
  for (const id of await store.projectIds()) {
    const counts = report.projects;
    counts.scanned += 1;
    let outcome = 'unchanged';
    let urls: string[] = [];
    try {
      const found = await store.updateProjectWorkspace(
        id,
        async (workspace) => {
          const map = workspaceManifests(workspace);
          if (!map) return undefined;
          const entries = await migrateWorkspace(map, hostedUrls);
          urls = Object.keys(entries);
          if (!urls.length) return undefined;
          outcome = 'changed';
          if (!apply) return undefined;
          const backup = `${backupRoot}/projects/${id}.json`;
          const previous = (await exists(backup))
            ? parseJson(await fsp.readFile(backup, 'utf8'))
            : { projectId: id, entries: {} };
          for (const [url, { before, after }] of Object.entries(entries)) {
            previous.entries[url] = {
              before: previous.entries[url]?.before ?? before,
              after,
            };
          }
          await fsp.mkdir(`${backupRoot}/projects`, { recursive: true });
          await writeFileAtomic(backup, JSON.stringify(previous));
          return workspace;
        },
      );
      if (!found) outcome = 'project-gone';
    } catch (error) {
      if (error instanceof MigrationAborted) throw error;
      counts.errors += 1;
      log(`ERROR project ${id}: ${error.message}`);
      continue;
    }
    if (outcome === 'changed') counts.changed += 1;
    else if (outcome === 'unchanged') counts.unchanged += 1;
    else bump(counts.skipped, outcome);
    if (outcome === 'changed') {
      verbose(
        `project ${id}: ${apply ? 'changed' : 'would change'} ${urls.join(', ')}`,
      );
    }
  }

  // 3. Snapshot files.
  for (const snapshot of await store.snapshots()) {
    const counts = report.snapshots;
    counts.scanned += 1;
    const relative = `${snapshot.hash}/workspace.json`;
    const label = `snapshot ${snapshot.id} ${relative}`;
    try {
      if (!snapshot.hash) {
        bump(counts.skipped, 'no-file');
        continue;
      }
      const absolute = insideRoot(uploadRoot, relative);
      let text: string;
      try {
        text = await fsp.readFile(absolute, 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        bump(counts.skipped, 'file-missing');
        continue;
      }
      const json = parseJson(text);
      const map = workspaceManifests(json);
      const entries = map ? await migrateWorkspace(map, hostedUrls) : {};
      if (!Object.keys(entries).length) {
        counts.unchanged += 1;
        continue;
      }
      counts.changed += 1;
      if (apply)
        await writeMigrated(
          absolute,
          relative,
          formatJson(json, jsonStyle(text)),
        );
      verbose(
        `${label}: ${apply ? 'changed' : 'would change'} ${Object.keys(entries).join(', ')}`,
      );
    } catch (error) {
      if (error instanceof MigrationAborted) throw error;
      counts.errors += 1;
      log(`ERROR ${label}: ${error.message}`);
    }
  }
  return report;
}

export interface RollbackReport {
  files: Counter;
  projects: Counter;
}

/**
 * Restores what the migration changed, from its backups. A file or a
 * workspace copy changed since the migration is left alone and reported.
 */
export async function rollbackManifests(
  store: MigrationStore,
  options: Pick<
    MigrationOptions,
    | 'uploadRoot'
    | 'backupRoot'
    | 'fileBaseUrls'
    | 'apply'
    | 'only'
    | 'verbose'
    | 'log'
  >,
): Promise<RollbackReport> {
  const { uploadRoot, backupRoot, apply, log } = options;
  const verbose = (line: string) => options.verbose && log(line);
  const report: RollbackReport = { files: counter(), projects: counter() };

  let onlyFiles: Set<string> | null = null;
  let onlyUrls: Set<string> | null = null;
  if (options.only) {
    const rows = (await store.manifests()).filter(
      (row) => options.only.has(row.id) && isHosted(row),
    );
    onlyFiles = new Set(rows.map((row) => `${row.hash}/${row.path}`));
    onlyUrls = manifestUrls(rows, options.fileBaseUrls);
  }

  // Files: manifests and snapshots.
  const filesRoot = `${backupRoot}/files`;
  for (const relative of await listFiles(filesRoot)) {
    if (relative.endsWith(MIGRATED_SHA_SUFFIX)) continue;
    if (onlyFiles && !onlyFiles.has(relative)) continue;
    const counts = report.files;
    counts.scanned += 1;
    try {
      const backup = insideRoot(filesRoot, relative);
      const shaFile = `${backup}${MIGRATED_SHA_SUFFIX}`;
      const target = insideRoot(uploadRoot, relative);
      const removeBackup = async () => {
        if (!apply) return;
        await fsp.rm(backup, { force: true });
        await fsp.rm(shaFile, { force: true });
      };
      if (!(await exists(target))) {
        bump(counts.skipped, 'file-gone');
        verbose(`${relative}: skipped, the file no longer exists`);
        continue;
      }
      const [current, original] = await Promise.all([
        fsp.readFile(target),
        fsp.readFile(backup),
      ]);
      if (current.equals(original)) {
        counts.unchanged += 1;
        await removeBackup();
        verbose(`${relative}: already as before the migration`);
        continue;
      }
      const migrated = (await exists(shaFile))
        ? (await fsp.readFile(shaFile, 'utf8')).trim()
        : null;
      if (migrated !== sha256(current)) {
        counts.errors += 1;
        log(
          `ERROR ${relative}: changed since the migration, not restored (original kept in ${backup})`,
        );
        continue;
      }
      if (apply) await writeFileAtomic(target, original);
      await removeBackup();
      counts.changed += 1;
      verbose(`${relative}: ${apply ? 'restored' : 'would be restored'}`);
    } catch (error) {
      counts.errors += 1;
      log(`ERROR ${relative}: ${error.message}`);
    }
  }

  // Project workspaces.
  const projectsRoot = `${backupRoot}/projects`;
  for (const name of await listFiles(projectsRoot)) {
    const match = name.match(/^(\d+)\.json$/);
    if (!match) continue;
    const id = Number(match[1]);
    const counts = report.projects;
    counts.scanned += 1;
    const backupPath = `${projectsRoot}/${name}`;
    try {
      const backup = parseJson(await fsp.readFile(backupPath, 'utf8'));
      const handled: string[] = [];
      let conflicts = 0;
      let restored = 0;
      const found = await store.updateProjectWorkspace(
        id,
        async (workspace) => {
          const map = workspaceManifests(workspace) ?? {};
          for (const [url, { before, after }] of Object.entries<any>(
            backup.entries,
          )) {
            if (onlyUrls && !onlyUrls.has(url)) continue;
            const current = map[url]?.json;
            if (current !== undefined && isDeepStrictEqual(current, after)) {
              map[url].json = before;
              restored += 1;
              handled.push(url);
            } else if (
              current === undefined ||
              isDeepStrictEqual(current, before)
            ) {
              handled.push(url);
            } else {
              conflicts += 1;
              log(
                `ERROR project ${id}: ${url} changed since the migration, not restored`,
              );
            }
          }
          return restored && apply ? workspace : undefined;
        },
      );
      if (!found) {
        bump(counts.skipped, 'project-gone');
        continue;
      }
      if (conflicts) counts.errors += 1;
      else if (restored) counts.changed += 1;
      else counts.unchanged += 1;
      if (apply) {
        for (const url of handled) delete backup.entries[url];
        if (Object.keys(backup.entries).length) {
          await writeFileAtomic(backupPath, JSON.stringify(backup));
        } else {
          await fsp.rm(backupPath, { force: true });
        }
      }
      if (restored) {
        verbose(
          `project ${id}: ${apply ? 'restored' : 'would restore'} ${restored} manifest copy(ies)`,
        );
      }
    } catch (error) {
      counts.errors += 1;
      log(`ERROR project ${id}: ${error.message}`);
    }
  }
  return report;
}
