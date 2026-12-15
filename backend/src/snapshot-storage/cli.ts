/***********************************************************
 * npm run snapshots:move-to-db -- [options]
 *
 * Moves the snapshots published before snapshots were stored in the
 * database: copies each `<upload>/<hash>/workspace.json` into
 * `snapshot_content`. Until a snapshot is copied, GET /snapshots/:hash reads
 * its old file, so links keep working during the move.
 *
 * Three steps, each a dry run unless --apply:
 * 1. (default) copy the files into the database; running it again changes
 *    nothing;
 * 2. --delete-files, later, once every snapshot is copied: delete the old
 *    files (only those identical to their copy in the database);
 * 3. --restore-files, for a rollback to a version that reads the files:
 *    write the file of every snapshot that only exists in the database.
 **********************************************************/
import { promises as fsp } from 'fs';
import { DataSource } from 'typeorm';
import {
  UPLOAD_FOLDER,
  DEFAULT_PROJECT_SNAPSHOT_FILE_NAME,
} from '../utils/constants';
import {
  exists,
  insideRoot,
  parseJson,
  writeFileAtomic,
} from '../manifest-image-services/files';
import { snapshotMaxBytes } from '../BaseEntities/snapshot/snapshot-size';

/** Same rule as the routes: a hash names a folder only when it is plain. */
const SNAPSHOT_HASH = /^[A-Za-z0-9]+$/;

const USAGE = `Usage: npm run snapshots:move-to-db -- [options]

Copies the workspace.json file of each published snapshot into the database
(table snapshot_content). Files stay in place: GET /snapshots/:hash serves
the database copy, or the file while there is none. Running it again changes
nothing. Nothing is written without --apply.

  --dry-run              List each snapshot, its file, its size and what
                         would be done (default)
  --apply                Do it
  --delete-files         Later step, once every snapshot is copied: delete
                         the old files (and their folder when empty) of the
                         snapshots whose database copy is identical
  --restore-files        Rollback: write back the file of each snapshot
                         that only exists in the database
  --only <id>            Only this snapshot id (repeatable)
  --upload-dir <dir>     Upload folder (default: ${UPLOAD_FOLDER})
  --verbose, -v          One line per snapshot when applying
  --help, -h             This help
`;

export type Mode = 'move' | 'delete-files' | 'restore-files';

export interface CliOptions {
  apply: boolean;
  mode: Mode;
  only: number[];
  uploadDir: string;
  verbose: boolean;
  help: boolean;
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    apply: false,
    mode: 'move',
    only: [],
    uploadDir: UPLOAD_FOLDER,
    verbose: false,
    help: false,
  };
  let dryRun = false;
  const modes = new Set<Mode>();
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
      case '--delete-files':
        modes.add('delete-files');
        break;
      case '--restore-files':
        modes.add('restore-files');
        break;
      case '--only': {
        const id = Number(value(i++, arg));
        if (!Number.isInteger(id) || id <= 0) {
          throw new Error(`--only needs a snapshot id, got ${argv[i]}`);
        }
        options.only.push(id);
        break;
      }
      case '--upload-dir':
        options.uploadDir = value(i++, arg);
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
  if (modes.size > 1) {
    throw new Error(
      '--delete-files and --restore-files cannot be used together',
    );
  }
  options.mode = [...modes][0] ?? 'move';
  return options;
}

/** A snapshot and whether its content is already in the database. */
export interface SnapshotRow {
  id: number;
  hash: string | null;
  moved: boolean;
}

/** Database access the command needs. */
export interface SnapshotStore {
  snapshots(): Promise<SnapshotRow[]>;
  /** The workspace text stored for this snapshot, or null. */
  content(snapshotId: number): Promise<string | null>;
  /**
   * Stores the content unless a row already exists (or the snapshot was
   * deleted meanwhile). True when a row was written.
   */
  insertContent(snapshotId: number, workspace: string): Promise<boolean>;
  close(): Promise<void>;
}

export interface Report {
  scanned: number;
  changed: number;
  unchanged: number;
  skipped: Record<string, number>;
  errors: number;
}

const newReport = (): Report => ({
  scanned: 0,
  changed: 0,
  unchanged: 0,
  skipped: {},
  errors: 0,
});

const skip = (report: Report, reason: string) => {
  report.skipped[reason] = (report.skipped[reason] ?? 0) + 1;
};

const MB = 1024 * 1024;
const megabytes = (bytes: number) => `${(bytes / MB).toFixed(2)} MB`;

const VERBS: Record<Mode, [string, string]> = {
  move: ['copied', 'would copy'],
  'delete-files': ['deleted', 'would delete'],
  'restore-files': ['restored', 'would restore'],
};

/** Runs one step over every snapshot; never throws for a single snapshot. */
export async function processAll(
  store: SnapshotStore,
  options: Pick<
    CliOptions,
    'apply' | 'mode' | 'only' | 'uploadDir' | 'verbose'
  >,
  log: (line: string) => void,
  maxBytes: number = snapshotMaxBytes(),
): Promise<Report> {
  const report = newReport();
  const [done, wouldDo] = VERBS[options.mode];
  // A dry run lists every snapshot; applying lists only what needs a look.
  const detail = (line: string) => {
    if (!options.apply || options.verbose) log(line);
  };
  for (const row of await store.snapshots()) {
    if (options.only.length && !options.only.includes(row.id)) continue;
    report.scanned += 1;
    const relative = `${row.hash}/${DEFAULT_PROJECT_SNAPSHOT_FILE_NAME}`;
    const label = `snapshot ${row.id} ${relative}`;
    try {
      if (!row.hash || !SNAPSHOT_HASH.test(row.hash)) {
        skip(report, 'invalid hash');
        log(`SKIP snapshot ${row.id}: invalid hash, no file to read`);
        continue;
      }
      const file = insideRoot(options.uploadDir, relative);
      const fileExists = await exists(file);

      if (options.mode === 'move') {
        if (row.moved) {
          report.unchanged += 1;
          detail(`${label}: already in the database`);
          continue;
        }
        if (!fileExists) {
          skip(report, 'file missing');
          log(
            `WARN ${label}: not in the database and no file: its link is broken`,
          );
          continue;
        }
        const text = await fsp.readFile(file, 'utf8');
        const size = Buffer.byteLength(text, 'utf8');
        try {
          parseJson(text);
        } catch {
          skip(report, 'not JSON');
          log(`WARN ${label}: not JSON, left on file`);
          continue;
        }
        if (size > maxBytes) {
          skip(report, 'over the size limit');
          log(
            `WARN ${label}: ${megabytes(size)}, OVER the ${megabytes(maxBytes)} limit: left on file, still served from it`,
          );
          continue;
        }
        if (options.apply) {
          if (!(await store.insertContent(row.id, text))) {
            report.unchanged += 1;
            detail(`${label}: already in the database`);
            continue;
          }
        }
        report.changed += 1;
        detail(
          `${label}: ${megabytes(size)}, ${options.apply ? done : wouldDo}`,
        );
        continue;
      }

      if (options.mode === 'delete-files') {
        if (!row.moved) {
          skip(report, 'not in the database yet');
          log(
            `SKIP ${label}: not in the database yet, file kept (run the copy first)`,
          );
          continue;
        }
        if (!fileExists) {
          report.unchanged += 1;
          detail(`${label}: no file left`);
          continue;
        }
        const [text, stored] = await Promise.all([
          fsp.readFile(file, 'utf8'),
          store.content(row.id),
        ]);
        if (stored !== text) {
          skip(report, 'file differs from the database');
          log(`WARN ${label}: differs from the database copy, file kept`);
          continue;
        }
        if (options.apply) {
          await fsp.rm(file);
          try {
            await fsp.rmdir(insideRoot(options.uploadDir, row.hash));
          } catch (error) {
            if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') {
              throw error;
            }
            log(`WARN snapshot ${row.id}: folder ${row.hash} not empty, kept`);
          }
        }
        report.changed += 1;
        detail(`${label}: ${options.apply ? done : wouldDo}`);
        continue;
      }

      // restore-files
      if (!row.moved) {
        report.unchanged += 1;
        detail(`${label}: not in the database, nothing to restore`);
        continue;
      }
      if (fileExists) {
        report.unchanged += 1;
        detail(`${label}: file present`);
        continue;
      }
      if (options.apply) {
        const text = await store.content(row.id);
        if (text === null) {
          skip(report, 'gone');
          continue;
        }
        await fsp.mkdir(insideRoot(options.uploadDir, row.hash), {
          recursive: true,
        });
        await writeFileAtomic(file, text);
      }
      report.changed += 1;
      detail(`${label}: ${options.apply ? done : wouldDo}`);
    } catch (error) {
      report.errors += 1;
      log(`ERROR ${label}: ${error.message}`);
    }
  }
  return report;
}

function printReport(
  log: (line: string) => void,
  report: Report,
  options: Pick<CliOptions, 'apply' | 'mode'>,
) {
  const [done, wouldDo] = VERBS[options.mode];
  const skipped = Object.entries(report.skipped)
    .map(([reason, n]) => `${reason} ${n}`)
    .join(', ');
  const total = Object.values(report.skipped).reduce((a, b) => a + b, 0);
  log(
    `Snapshots: scanned ${report.scanned}, ${options.apply ? done : wouldDo} ${report.changed}, unchanged ${report.unchanged}, ` +
      `skipped ${total}${skipped ? ` (${skipped})` : ''}, errors ${report.errors}`,
  );
}

const TITLES: Record<Mode, string> = {
  move: 'Copy snapshot files into the database',
  'delete-files': 'Delete snapshot files already in the database',
  'restore-files': 'Write back snapshot files from the database',
};

/** Runs the command; returns the exit code. */
export async function run(
  argv: string[],
  store: () => Promise<SnapshotStore>,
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
  const mode = options.apply ? 'APPLY' : 'DRY RUN (add --apply to write)';
  log(`${TITLES[options.mode]}: ${mode}`);
  log(`Upload folder: ${options.uploadDir}`);
  const db = await store();
  try {
    const report = await processAll(db, options, log);
    printReport(log, report, options);
    return report.errors ? 1 : 0;
  } catch (error) {
    log(`ERROR ${error.stack}`);
    return 1;
  } finally {
    await db.close();
  }
}

/** The store on an open connection (the backend's database, or a test one). */
export function databaseStore(db: DataSource, close = () => db.destroy()) {
  const store: SnapshotStore = {
    snapshots: async () =>
      (
        await db.query(
          `SELECT s.id, s.hash, (c.snapshotId IS NOT NULL) AS moved
           FROM snapshot s
           LEFT JOIN snapshot_content c ON c.snapshotId = s.id
           ORDER BY s.id`,
        )
      ).map((row: { id: number; hash: string | null; moved: unknown }) => ({
        id: Number(row.id),
        hash: row.hash,
        moved: Number(row.moved) === 1,
      })),
    content: async (snapshotId) => {
      const [row] = await db.query(
        'SELECT workspace FROM snapshot_content WHERE snapshotId = ?',
        [snapshotId],
      );
      return row ? row.workspace : null;
    },
    insertContent: async (snapshotId, workspace) => {
      // Inserted only while the snapshot exists and has no content yet.
      const result = await db.query(
        `INSERT INTO snapshot_content (snapshotId, workspace, size)
         SELECT s.id, ?, ? FROM snapshot s
         WHERE s.id = ?
           AND NOT EXISTS (SELECT 1 FROM snapshot_content c WHERE c.snapshotId = s.id)`,
        [workspace, Buffer.byteLength(workspace, 'utf8'), snapshotId],
      );
      return Number(result?.affectedRows ?? 0) > 0;
    },
    close,
  };
  return store;
}

/** The database of the backend's environment (DB_* variables). */
async function backendDatabase(): Promise<SnapshotStore> {
  const db = new DataSource({
    type: 'mariadb',
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 3306),
    username: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_DATABASE,
  });
  await db.initialize();
  return databaseStore(db);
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
