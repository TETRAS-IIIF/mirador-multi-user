# Backup and restore

`backup.sh` (or `just backup`) saves what cannot be rebuilt:

- the **database** (users, projects, manifests, annotations), through `just mysql_dump`;
- the **upload folder** (`HTTP_FOLDER`, the folder Caddy serves): uploaded media and the manifests hosted by the platform. It is the only copy of these files.

Everything else is rebuilt from git and `.env` (keep a copy of `.env` somewhere safe yourself: it holds the secrets and is not in the backup).
Regenerable data, such as an image server's tile cache, must not be backed up: keep it outside `HTTP_FOLDER`, or list it in `BACKUP_EXCLUDE`.

## What a backup looks like

Each run writes one snapshot:

```
$BACKUP_DIR/2026-11-30_030000/
  db.sql.gz     database dump (gzip)
  files/        copy of HTTP_FOLDER, same tree
  SHA256SUMS    checksums of db.sql.gz and of every file in files/
```

`files/` is made with `rsync --link-dest`: a file unchanged since the previous snapshot is a hard link to it, so it costs no disk space, while every snapshot stays a complete, browsable folder (restoring is a plain copy). Uploaded media are mostly already compressed (images, video), so a daily `tar.gz` would recompress and store the whole folder again each day for little gain.
The checksums of unchanged files are taken from the previous snapshot, so a run only reads new or changed files.

A snapshot is written into `.incomplete-<date>` and renamed only when everything succeeded. Any failure (database unreachable, truncated dump, rsync error, disk full…) stops the script with a non-zero exit code and leaves no partial snapshot. Two runs cannot overlap (lock file `$BACKUP_DIR/.lock`).

## Settings

Environment variables of the shell that runs the script (cron line or `export`). The script never reads `.env`: the database dump goes through `just mysql_dump`, and `docker compose` reads `.env` itself.

| Variable | Default | Meaning |
|---|---|---|
| `BACKUP_DIR` | `./backups` (next to `backup.sh`) | Where snapshots are written. Prefer another disk than the data. Must not be inside the upload folder. |
| `BACKUP_KEEP_DAILY` | `7` | Keep the latest snapshot of each of the last N days that have one. |
| `BACKUP_KEEP_WEEKLY` | `4` | Keep the latest snapshot of each of the last M ISO weeks that have one. |
| `BACKUP_UPLOAD_DIR` | `HTTP_FOLDER` if exported, else the host folder mounted on `/srv` in the `caddy` container | Upload folder to save. |
| `BACKUP_EXCLUDE` | empty | Space-separated rsync patterns left out of `files/`, relative to the upload folder (e.g. `/cantaloupe-cache *.tmp`). |
| `BACKUP_REMOTE` | empty | rsync target for an off-site copy, e.g. `backup@backup.example.org:/srv/backups/mmu`. When set, the whole `BACKUP_DIR` is mirrored there after each snapshot. |
| `BACKUP_SKIP_DB` | empty | `1` skips the database dump. For testing only: such a snapshot cannot restore an instance. |

Rotation runs after each successful snapshot: a snapshot is kept when it is one of the daily or one of the weekly ones, the others are deleted. Several runs on the same day leave only the latest of that day. The snapshot just made is always kept.

### Off-site copy

`BACKUP_REMOTE` is passed to `rsync -aH --delete`: `-H` keeps the hard links, so the remote side uses about as much space as `BACKUP_DIR`; `--delete` applies the same rotation there. The script holds no credentials: the connection uses the ssh keys and `~/.ssh/config` of the user running it. Set up a dedicated key, allowed only on the backup host (for example with `rrsync` in its `authorized_keys`), and run the script once by hand to accept the host key. If the copy fails, the script exits non-zero; the local snapshot is kept.

## Setting up the cron job

The user running it needs `just`, `docker` (or `docker-compose`) and `rsync` in its `PATH`, access to Docker, and read access to the upload folder (files written by the backend container usually belong to root: run it as root, or check the permissions).

```cron
PATH=/usr/local/bin:/usr/bin:/bin
0 3 * * * cd /srv/mirador-multi-user && BACKUP_DIR=/var/backups/mmu ./backup.sh >> /var/log/mmu-backup.log 2>&1
```

Check the log after the first run: it lists the dump size, the number and size of files saved, how much new disk space the snapshot took, and which old snapshots were removed.

## Restore

Restore the database and the files **from the same snapshot**: annotation and manifest rows point to files by path.

### 1. Check the snapshot

```bash
cd /var/backups/mmu/2026-11-30_030000
sha256sum -c --quiet SHA256SUMS
```

No output means every file matches. (Some `sha256sum` builds other than GNU coreutils misread lines for file names that contain a backslash; GNU `sha256sum` handles them.)

### 2. Database (DESTRUCTIVE)

`just mysql_restore` **erases the current database** and replaces it with the dump. Make a dump of the current state first if there is any chance you need it.

From the `mirador-multi-user` folder, with the stack running:

```bash
just mysql_dump
just mysql_restore /var/backups/mmu/2026-11-30_030000/db.sql.gz
```

`scripts/test-restore.sh` checks these two recipes on a throwaway database, without touching this one.

It asks for confirmation. Then restart the backend so it starts on the restored data (it also applies migrations if the dump is older than the code):

```bash
just restart backend
```

### 3. Files

Copy the snapshot back into the upload folder (`HTTP_FOLDER` in `.env`, `./upload` in the production sample). Run it as the same user that ran the backup (root, usually), so owners and permissions are restored as they were.

```bash
rsync -a /var/backups/mmu/2026-11-30_030000/files/ ./upload/
```

This puts back every file of the snapshot and keeps files uploaded since. To get exactly the snapshot's state (files added after it are deleted), add `--delete`, and use it only together with a database restore from the same snapshot.

To restore a single file, copy it from `files/` with its folder name: files are served at `CADDY_URL/<folder>/<file>`.

### 4. Check

`just smoke` checks that every service answers; then open a project with uploaded media and check that its images load.
