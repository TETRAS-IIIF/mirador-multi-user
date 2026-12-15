# Published snapshots

Publishing a project creates a **snapshot**: a frozen copy of its Mirador workspace, with its annotations inlined. Anyone with the link `<frontend>/mirador/<hash>/workspace.json` can open it, without an account.

## Where snapshots live

- The workspace JSON is stored in the database, table `snapshot_content` (one row per snapshot, deleted with it). Database backups (`just mysql_dump`, `backup.sh`) include it.
- The public page reads it from the backend, `GET /snapshots/:hash`, never from Caddy. The backend answers 404, never 403, when publishing is off (`ALLOW_PUBLISH` setting), when the hash is unknown or malformed, or when an admin took the snapshot down.
- Responses carry `Cache-Control: public, max-age=60` and an `ETag`: a second read answers `304 Not Modified` without reading the content. The route is rate-limited per client address (120 requests a minute).
- A snapshot larger than `SNAPSHOT_MAX_SIZE_MB` (15 MB by default, below MariaDB's default `max_allowed_packet` of 16 MB) is refused with a 413 and a message giving both sizes. See [ENVIRONMENT.md](../ENVIRONMENT.md).
- `GET /snapshots/:hash/thumbnail` serves the WebP thumbnail of a snapshot listed in Explore (404 when Explore is off, the snapshot is not listed, or it is moderated).

## Moving snapshots published as files

Snapshots published before this change are files, `upload/<hash>/workspace.json`. They keep working right after the upgrade: while a snapshot has no row in `snapshot_content`, `GET /snapshots/:hash` reads its old file. Move them with `just snapshots-move-to-db` (from the MMU folder, with the stack running). Every step is a dry run unless `--apply` is given, and can be run again safely.

1. **Dry run**: lists each snapshot, its file, its size, and flags those over the size limit or without a file.

   ```bash
   just snapshots-move-to-db
   ```

2. **Copy** the files into the database, as they are (the files stay in place). A second run copies nothing.

   ```bash
   just snapshots-move-to-db --apply
   ```

   A snapshot over the limit is left on file (and still served from it): raise `SNAPSHOT_MAX_SIZE_MB` together with MariaDB's `max_allowed_packet` and run it again, or leave it there.

3. **Later**, once you are happy with the new version and every snapshot is copied: back up, then delete the old files. Only files identical to their database copy are deleted, and their folder only when nothing else is left in it.

   ```bash
   just backup
   just snapshots-move-to-db --delete-files
   just snapshots-move-to-db --delete-files --apply
   ```

Options: `--only <id>` (repeatable) limits a step to some snapshots, `--verbose` prints one line per snapshot when applying, `--help` lists them all.

## Rollback

- **Before step 3**, nothing was removed: going back means deploying the previous version. Snapshots created since the upgrade only exist in the database, so write their files first:

  ```bash
  just snapshots-move-to-db --restore-files
  just snapshots-move-to-db --restore-files --apply
  ```

  Then deploy the previous version and revert the migration `SnapshotPublishing1797400000000` if you want the tables gone (`docker compose exec backend npm run typeorm:revert-migration`; it drops `snapshot_content`, so restore the files first).
- **After step 3**, run `--restore-files --apply` the same way: it writes back every file from the database.
