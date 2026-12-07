/***********************************************************
 * npm run manifests:write-metadata -- [options]
 *
 * Writes the metadata saved in MMU into the `metadata` list of the
 * manifests MMU hosts, for manifests whose metadata was saved before MMU
 * did it on each save. Same rules as on save (see
 * BaseEntities/metadata/manifest-metadata.ts).
 **********************************************************/
import { promises as fsp } from 'fs';
import { DataSource } from 'typeorm';
import { LOGS_FOLDER, UPLOAD_FOLDER } from '../utils/constants';
import { writeMetadataIntoManifest } from '../BaseEntities/metadata/manifest-metadata';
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
} from '../manifest-image-services/files';

const USAGE = `Usage: npm run manifests:write-metadata -- [options]

Writes the metadata saved in MMU into the "metadata" list of the manifests
MMU hosts (uploaded or created; linked manifests are never touched). Only
"metadata" changes. Running it again changes nothing.
Nothing is written without --apply.

  --dry-run              Report what would change (default)
  --apply                Write the changes (backups first)
  --rollback             Put back the files as they were before the first
                         run, from the backups (with --apply)
  --only <id>            Only this manifest id (repeatable)
  --upload-dir <dir>     Upload folder (default: ${UPLOAD_FOLDER})
  --backup-dir <dir>     Backup folder, not served publicly
                         (default: ${LOGS_FOLDER}/manifest-metadata-backup)
  --verbose, -v          One line per manifest
  --help, -h             This help
`;

/** Suffix of the file holding the checksum of what a run wrote. */
export const WRITTEN_SHA_SUFFIX = '.written.sha256';

export interface CliOptions {
  apply: boolean;
  rollback: boolean;
  only: number[];
  uploadDir: string;
  backupDir: string;
  verbose: boolean;
  help: boolean;
}

/** Metadata of one format saved for one manifest. */
export interface ManifestMetadataRow {
  id: number;
  origin: string;
  hash: string | null;
  path: string | null;
  metadata: unknown;
  fields: unknown;
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    apply: false,
    rollback: false,
    only: [],
    uploadDir: UPLOAD_FOLDER,
    backupDir: `${LOGS_FOLDER}/manifest-metadata-backup`,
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

function printReport(log: (line: string) => void, report: Report) {
  const skipped = Object.entries(report.skipped)
    .map(([reason, n]) => `${reason} ${n}`)
    .join(', ');
  const total = Object.values(report.skipped).reduce((a, b) => a + b, 0);
  log(
    `Manifests: scanned ${report.scanned}, changed ${report.changed}, unchanged ${report.unchanged}, ` +
      `skipped ${total}${skipped ? ` (${skipped})` : ''}, errors ${report.errors}`,
  );
}

/** Writes each manifest's saved metadata into its file. */
export async function writeAll(
  rows: ManifestMetadataRow[],
  options: Pick<
    CliOptions,
    'apply' | 'uploadDir' | 'backupDir' | 'verbose' | 'only'
  >,
  log: (line: string) => void,
): Promise<Report> {
  const report = newReport();
  const byManifest = new Map<number, ManifestMetadataRow[]>();
  for (const row of rows) {
    if (options.only.length && !options.only.includes(row.id)) continue;
    byManifest.set(row.id, [...(byManifest.get(row.id) ?? []), row]);
  }
  for (const [id, formats] of byManifest) {
    report.scanned += 1;
    const { origin, hash, path } = formats[0];
    if (origin === 'link' || !path) {
      skip(report, 'linked');
      continue;
    }
    const relative = `${hash ?? ''}/${path}`.replace(/^\//, '');
    try {
      const file = insideRoot(options.uploadDir, relative);
      if (!(await exists(file))) {
        skip(report, 'file missing');
        log(`SKIP manifest ${id}: ${relative} is missing`);
        continue;
      }
      const text = await fsp.readFile(file, 'utf8');
      let json: unknown;
      try {
        json = parseJson(text);
      } catch {
        skip(report, 'not JSON');
        log(`SKIP manifest ${id}: ${relative} is not JSON`);
        continue;
      }
      let changed = false;
      let skipped: string | undefined;
      for (const format of formats) {
        // The values saved are the previous ones too: only what MMU holds
        // now is written, nothing is removed.
        const result = writeMetadataIntoManifest(
          json,
          format.fields,
          format.metadata as Record<string, unknown>,
          format.metadata as Record<string, unknown>,
        );
        if (result.skipped) {
          skipped = result.skipped;
          break;
        }
        json = result.json;
        changed = changed || result.changed;
      }
      if (skipped) {
        skip(report, skipped);
        log(`SKIP manifest ${id}: ${skipped}`);
        continue;
      }
      if (!changed) {
        report.unchanged += 1;
        if (options.verbose) log(`unchanged manifest ${id}`);
        continue;
      }
      report.changed += 1;
      if (options.verbose || !options.apply) {
        log(`${options.apply ? 'write' : 'would write'} manifest ${id}`);
      }
      if (options.apply) {
        const next = formatJson(json, jsonStyle(text));
        const backup = insideRoot(options.backupDir, relative);
        await backupOnce(file, backup);
        await writeFileAtomic(file, next);
        await writeFileAtomic(`${backup}${WRITTEN_SHA_SUFFIX}`, sha256(next));
      }
    } catch (error) {
      report.errors += 1;
      log(`ERROR manifest ${id}: ${error.message}`);
    }
  }
  return report;
}

/**
 * Puts back the files from their backups, when they are still as a run
 * wrote them (a file saved since is left alone and reported).
 */
export async function rollbackAll(
  options: Pick<CliOptions, 'apply' | 'uploadDir' | 'backupDir' | 'verbose'>,
  log: (line: string) => void,
): Promise<Report> {
  const report = newReport();
  const backups = (await listFiles(options.backupDir)).filter(
    (name) => !name.endsWith(WRITTEN_SHA_SUFFIX),
  );
  for (const relative of backups) {
    report.scanned += 1;
    try {
      const backup = insideRoot(options.backupDir, relative);
      const shaFile = `${backup}${WRITTEN_SHA_SUFFIX}`;
      const file = insideRoot(options.uploadDir, relative);
      if (!(await exists(file))) {
        skip(report, 'file missing');
        continue;
      }
      const current = await fsp.readFile(file);
      const written = (await exists(shaFile))
        ? (await fsp.readFile(shaFile, 'utf8')).trim()
        : '';
      if (sha256(current) !== written) {
        report.errors += 1;
        log(
          `ERROR ${relative}: changed since the run, not restored (original kept in ${backup})`,
        );
        continue;
      }
      report.changed += 1;
      if (options.verbose || !options.apply) {
        log(`${options.apply ? 'restore' : 'would restore'} ${relative}`);
      }
      if (options.apply) {
        await writeFileAtomic(file, await fsp.readFile(backup));
        await fsp.rm(backup, { force: true });
        await fsp.rm(shaFile, { force: true });
      }
    } catch (error) {
      report.errors += 1;
      log(`ERROR ${relative}: ${error.message}`);
    }
  }
  return report;
}

/** Runs the command; returns the exit code. */
export async function run(
  argv: string[],
  store: () => Promise<{
    rows: () => Promise<ManifestMetadataRow[]>;
    close: () => Promise<void>;
  }>,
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
  log(`${options.rollback ? 'Rollback' : 'Write metadata'}: ${mode}`);
  log(`Upload folder: ${options.uploadDir}; backups: ${options.backupDir}`);

  if (options.rollback) {
    const report = await rollbackAll(options, log);
    printReport(log, report);
    return report.errors ? 1 : 0;
  }
  const db = await store();
  try {
    const report = await writeAll(await db.rows(), options, log);
    printReport(log, report);
    return report.errors ? 1 : 0;
  } catch (error) {
    log(`ERROR ${error.stack}`);
    return 1;
  } finally {
    await db.close();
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
  const parse = (value: unknown) =>
    typeof value === 'string' ? JSON.parse(value) : value;
  return {
    rows: async (): Promise<ManifestMetadataRow[]> =>
      (
        await db.query(
          `SELECT m.id, m.origin, m.hash, m.path, md.metadata, f.metadata AS fields
           FROM metadata md
           JOIN manifest m ON m.id = md.objectId
           JOIN metadata_format f ON f.id = md.metadataFormatId
           WHERE md.objectType = 'manifest'
           ORDER BY m.id, f.id`,
        )
      ).map((row: ManifestMetadataRow) => ({
        ...row,
        metadata: parse(row.metadata),
        fields: parse(row.fields),
      })),
    close: () => db.destroy(),
  };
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
