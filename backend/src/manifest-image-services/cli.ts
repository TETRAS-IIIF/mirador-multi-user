/***********************************************************
 * npm run manifests:add-image-services -- [options]
 *
 * Adds IIIF image services (Cantaloupe) to the images of the manifests MMU
 * hosts, made before the image server was enabled. See
 * cantaloupe/README.md, "Migrating existing manifests".
 **********************************************************/
import { DataSource } from 'typeorm';
import { UPLOAD_FOLDER, LOGS_FOLDER } from '../utils/constants';
import {
  fileServerBaseUrl,
  imageServerBaseUrl,
  imageServiceId,
} from '../utils/upload-urls';
import {
  Counter,
  migrateManifests,
  MigrationAborted,
  MigrationStore,
  rollbackManifests,
} from './migrate';
import { ImageResolution } from './transform';

const USAGE = `Usage: npm run manifests:add-image-services -- [options]

Adds IIIF image services to the images of the manifests hosted by MMU
(uploaded or created; linked manifests are never touched), and to the
copies of those manifests kept in project workspaces and snapshots.
Nothing is written without --apply.

  --dry-run              Report what would change (default)
  --apply                Write the changes (backups first)
  --rollback             Undo a previous run from its backups (with --apply)
  --only <id>            Only this manifest id (repeatable)
  --old-base-url <url>   An older CADDY_URL the manifests may use (repeatable)
  --image-server-url <url>
                         Public URL of the image server
                         (default: IIIF_IMAGE_SERVER_URL)
  --check-server         Before writing, check the image server serves one
                         of the images (info.json, same size)
  --check-server-url <url>
                         URL to reach the image server from here, when it
                         differs (dev: http://cantaloupe:8182)
  --manifests-only       Leave project workspaces and snapshots alone
  --upload-dir <dir>     Upload folder (default: ${UPLOAD_FOLDER})
  --backup-dir <dir>     Backup folder, not served publicly
                         (default: ${LOGS_FOLDER}/iiif-service-backup)
  --verbose, -v          One line per manifest, project and snapshot
  --help, -h             This help
`;

export interface CliOptions {
  apply: boolean;
  rollback: boolean;
  only: number[];
  oldBaseUrls: string[];
  imageServerUrl: string;
  checkServer: boolean;
  checkServerUrl: string;
  manifestsOnly: boolean;
  uploadDir: string;
  backupDir: string;
  verbose: boolean;
  help: boolean;
}

const trimUrl = (url: string) => url.trim().replace(/\/+$/, '');

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    apply: false,
    rollback: false,
    only: [],
    oldBaseUrls: [],
    imageServerUrl: imageServerBaseUrl(),
    checkServer: false,
    checkServerUrl: '',
    manifestsOnly: false,
    uploadDir: UPLOAD_FOLDER,
    backupDir: `${LOGS_FOLDER}/iiif-service-backup`,
    verbose: false,
    help: false,
  };
  let dryRun = false;
  const value = (i: number, flag: string) => {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`${flag} needs a value`);
    }
    return next;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--dry-run':
        dryRun = true;
        break;
      case '--apply':
        options.apply = true;
        break;
      case '--rollback':
        options.rollback = true;
        break;
      case '--only': {
        const id = Number(value(i++, arg));
        if (!Number.isInteger(id) || id <= 0) {
          throw new Error(`--only needs a manifest id, got ${argv[i]}`);
        }
        options.only.push(id);
        break;
      }
      case '--old-base-url':
        options.oldBaseUrls.push(trimUrl(value(i++, arg)));
        break;
      case '--image-server-url':
        options.imageServerUrl = trimUrl(value(i++, arg));
        break;
      case '--check-server':
        options.checkServer = true;
        break;
      case '--check-server-url':
        options.checkServerUrl = trimUrl(value(i++, arg));
        options.checkServer = true;
        break;
      case '--manifests-only':
        options.manifestsOnly = true;
        break;
      case '--upload-dir':
        options.uploadDir = value(i++, arg);
        break;
      case '--backup-dir':
        options.backupDir = value(i++, arg);
        break;
      case '--verbose':
      case '-v':
        options.verbose = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (dryRun && options.apply) {
    throw new Error('--dry-run and --apply cannot be used together');
  }
  return options;
}

/**
 * Checks the image server answers for one image with the size the
 * migration writes, and, when reached at its public URL, with the id the
 * manifests will use.
 */
export function serverChecker(publicUrl: string, checkUrl: string) {
  return async (image: ImageResolution) => {
    const serviceId = imageServiceId(image.hash, image.fileName, 3, publicUrl);
    const infoUrl = `${imageServiceId(image.hash, image.fileName, 3, checkUrl || publicUrl)}/info.json`;
    const response = await fetch(infoUrl, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`${infoUrl} answered ${response.status}`);
    }
    const info: any = await response.json();
    if (info.width !== image.width || info.height !== image.height) {
      throw new Error(
        `${infoUrl} gives ${info.width}x${info.height}, the file is ${image.width}x${image.height}`,
      );
    }
    if (!checkUrl && info.id !== serviceId) {
      throw new Error(
        `${infoUrl} gives id ${info.id}, manifests would use ${serviceId}: check Cantaloupe's base_uri`,
      );
    }
  };
}

/** Database access with plain SQL, no entity loading. */
export function sqlStore(db: DataSource): MigrationStore {
  const parse = (value: unknown) =>
    typeof value === 'string' ? JSON.parse(value) : value;
  return {
    manifests: () =>
      db.query('SELECT id, origin, hash, path FROM manifest ORDER BY id'),
    snapshots: () => db.query('SELECT id, hash FROM snapshot ORDER BY id'),
    projectIds: async () =>
      (await db.query('SELECT id FROM project ORDER BY id')).map(
        (row: { id: number }) => row.id,
      ),
    updateProjectWorkspace: (id, change) =>
      db.transaction(async (manager) => {
        const rows = await manager.query(
          'SELECT userWorkspace FROM project WHERE id = ? FOR UPDATE',
          [id],
        );
        if (!rows.length) return false;
        const workspace = parse(rows[0].userWorkspace);
        const next = await change(workspace);
        if (next !== undefined) {
          // updated_at = updated_at keeps the project's modification date.
          await manager.query(
            'UPDATE project SET userWorkspace = ?, updated_at = updated_at WHERE id = ?',
            [JSON.stringify(next), id],
          );
        }
        return true;
      }),
  };
}

function printCounter(log: (line: string) => void, name: string, c: Counter) {
  const skipped = Object.entries(c.skipped)
    .map(([reason, n]) => `${reason} ${n}`)
    .join(', ');
  log(
    `${name}: scanned ${c.scanned}, changed ${c.changed}, unchanged ${c.unchanged}, ` +
      `skipped ${Object.values(c.skipped).reduce((a, b) => a + b, 0)}${skipped ? ` (${skipped})` : ''}, ` +
      `errors ${c.errors}`,
  );
}

/** Runs the command; returns the exit code. */
export async function run(
  argv: string[],
  store: () => Promise<{ store: MigrationStore; close: () => Promise<void> }>,
  log: (line: string) => void = console.log,
): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    log(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    log(USAGE);
    return 0;
  }
  const fileBaseUrls = [
    ...new Set([fileServerBaseUrl(), ...options.oldBaseUrls].filter(Boolean)),
  ];
  if (!options.rollback) {
    if (!options.imageServerUrl) {
      log(
        'IIIF_IMAGE_SERVER_URL is empty: enable the image server first (cantaloupe/README.md), or pass --image-server-url.',
      );
      return 2;
    }
    if (!fileBaseUrls.length) {
      log('CADDY_URL is empty: pass the file server URL with --old-base-url.');
      return 2;
    }
  }

  const mode = options.apply ? 'APPLY' : 'DRY RUN (add --apply to write)';
  log(`${options.rollback ? 'Rollback' : 'Add image services'}: ${mode}`);
  log(`Upload folder: ${options.uploadDir}; backups: ${options.backupDir}`);
  if (!options.rollback) {
    log(`File server URLs: ${fileBaseUrls.join(', ')}`);
    log(`Image server: ${options.imageServerUrl}`);
  }

  const { store: db, close } = await store();
  try {
    const common = {
      uploadRoot: options.uploadDir,
      backupRoot: options.backupDir,
      fileBaseUrls,
      apply: options.apply,
      only: options.only.length ? new Set(options.only) : undefined,
      verbose: options.verbose,
      log,
    };
    if (options.rollback) {
      const report = await rollbackManifests(db, common);
      printCounter(log, 'Files (manifests and snapshots)', report.files);
      printCounter(log, 'Project workspaces', report.projects);
      return report.files.errors + report.projects.errors ? 1 : 0;
    }
    const report = await migrateManifests(db, {
      ...common,
      imageServerUrl: options.imageServerUrl,
      workspaces: !options.manifestsOnly,
      checkServer: options.checkServer
        ? serverChecker(options.imageServerUrl, options.checkServerUrl)
        : undefined,
    });
    printCounter(log, 'Manifest files', report.manifests);
    printCounter(log, 'Project workspaces', report.projects);
    printCounter(log, 'Snapshots', report.snapshots);
    const images = report.images;
    const skipped = Object.entries(images.skipped)
      .map(([reason, n]) => `${reason} ${n}`)
      .join(', ');
    log(
      `Images: services added ${images.servicesAdded}, sizes set ${images.sizesSet}, ` +
        `formats fixed ${images.formatsFixed}, thumbnails fixed ${images.thumbnailsFixed}` +
        `${skipped ? `; no new service: ${skipped}` : ''}`,
    );
    if (options.checkServer && images.servicesAdded === 0) {
      log('Image server not checked: no service to add.');
    }
    const errors =
      report.manifests.errors +
      report.projects.errors +
      report.snapshots.errors;
    return errors ? 1 : 0;
  } catch (error) {
    log(
      error instanceof MigrationAborted
        ? error.message
        : `ERROR ${error.stack}`,
    );
    return 1;
  } finally {
    await close();
  }
}

/** The database of the backend's environment (DB_* variables). */
async function backendDatabase() {
  const db = new DataSource({
    type: 'mariadb',
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 3306),
    username: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_DATABASE,
  });
  await db.initialize();
  return { store: sqlStore(db), close: () => db.destroy() };
}

if (require.main === module) {
  run(process.argv.slice(2), backendDatabase).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}
