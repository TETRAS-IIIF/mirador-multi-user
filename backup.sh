#!/usr/bin/env bash
# Back up the database and the uploaded files (the folder Caddy serves, HTTP_FOLDER).
# Meant to run from cron on the server; see docs/BACKUP.md for setup and restore.
#
# Each run writes one snapshot directory  $BACKUP_DIR/YYYY-MM-DD_HHMMSS/ :
#   db.sql.gz   database dump (just mysql_dump)
#   files/      copy of the upload folder; files unchanged since the previous
#               snapshot are hard links to it, so they take no extra space
#   SHA256SUMS  checksums of everything above (sha256sum -c SHA256SUMS)
#
# Settings (environment variables, nothing is read from .env here):
#   BACKUP_DIR          where snapshots go            (default: <this dir>/backups)
#   BACKUP_KEEP_DAILY   last snapshot of the N latest days to keep  (default: 7)
#   BACKUP_KEEP_WEEKLY  last snapshot of the M latest weeks to keep (default: 4)
#   BACKUP_UPLOAD_DIR   upload folder to save (default: HTTP_FOLDER if exported,
#                       else the host folder mounted on /srv in the caddy container)
#   BACKUP_EXCLUDE      space-separated rsync patterns left out of files/
#                       (for regenerable data such as an image server cache)
#   BACKUP_REMOTE       optional rsync target (user@host:/path); when set, the
#                       whole BACKUP_DIR is mirrored there after the snapshot.
#                       Authentication comes from the user's ssh config/keys.
#   BACKUP_SKIP_DB=1    skip the database dump (testing only)
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")"
app_dir=$PWD

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

backup_dir=${BACKUP_DIR:-$app_dir/backups}
keep_daily=${BACKUP_KEEP_DAILY:-7}
keep_weekly=${BACKUP_KEEP_WEEKLY:-4}
[[ $keep_daily =~ ^[0-9]+$ && $keep_weekly =~ ^[0-9]+$ ]] ||
  die "BACKUP_KEEP_DAILY and BACKUP_KEEP_WEEKLY must be integers"
command -v rsync >/dev/null || die "rsync is not installed"

# ─── Upload folder ───────────────────────────────────────────────────────────
upload_dir=${BACKUP_UPLOAD_DIR:-${HTTP_FOLDER:-}}
if [[ -z $upload_dir ]]; then
  # Same compose project as the just recipes: docker compose reads .env itself.
  compose="docker compose"
  command -v docker-compose >/dev/null 2>&1 && compose=docker-compose
  caddy_id=$($compose ps -a -q caddy 2>/dev/null || true)
  [[ -n $caddy_id ]] ||
    die "cannot find the caddy container to locate the upload folder: set BACKUP_UPLOAD_DIR"
  upload_dir=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/srv"}}{{.Source}}{{end}}{{end}}' "$caddy_id")
fi
[[ -n $upload_dir ]] || die "upload folder not found: set BACKUP_UPLOAD_DIR"
[[ $upload_dir = /* ]] || upload_dir=$app_dir/$upload_dir
[[ -d $upload_dir ]] || die "upload folder $upload_dir does not exist"
upload_dir=$(readlink -f "$upload_dir")

# ─── Lock and working directory ──────────────────────────────────────────────
mkdir -p "$backup_dir"
backup_dir=$(readlink -f "$backup_dir")
case "$backup_dir/" in
  "$upload_dir"/*) die "BACKUP_DIR must not be inside the upload folder" ;;
esac
exec 9>"$backup_dir/.lock"
flock -n 9 || die "another backup is running (lock $backup_dir/.lock)"

stamp=$(date +%Y-%m-%d_%H%M%S)
snapshot=$backup_dir/$stamp
[[ ! -e $snapshot ]] || die "$snapshot already exists"
work=$backup_dir/.incomplete-$stamp
# Leftovers of an interrupted run are never valid snapshots.
rm -rf "$backup_dir"/.incomplete-*
cleanup() { rm -rf "$work"; }
trap cleanup EXIT
mkdir "$work"

list_snapshots() {
  find "$backup_dir" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended \
    -regex '.*/[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}' -printf '%f\n' | sort "$@"
}

# Latest complete snapshot, used as hard-link base.
previous=$(list_snapshots | tail -n 1)

log "Backup $stamp -> $snapshot"

# ─── Database ────────────────────────────────────────────────────────────────
if [[ ${BACKUP_SKIP_DB:-} == 1 ]]; then
  log "Database: skipped (BACKUP_SKIP_DB=1)"
else
  just mysql_dump "$work/db.sql.gz" >/dev/null
  gzip -t "$work/db.sql.gz" || die "database dump is not a valid gzip file"
  # mariadb-dump writes this line last: its absence means a truncated dump.
  zcat "$work/db.sql.gz" | tail -n 1 | grep -q -- '-- Dump completed' ||
    die "database dump is incomplete"
  log "Database: db.sql.gz $(du -h "$work/db.sql.gz" | cut -f1)"
fi

# ─── Files ───────────────────────────────────────────────────────────────────
rsync_args=(-a --delete)
if [[ -n $previous ]]; then
  rsync_args+=(--link-dest="$backup_dir/$previous/files")
fi
read -r -a excludes <<< "${BACKUP_EXCLUDE:-}"
for pattern in "${excludes[@]}"; do
  rsync_args+=(--exclude="$pattern")
done
rsync "${rsync_args[@]}" "$upload_dir/" "$work/files/"
file_count=$(find "$work/files" -type f | wc -l)
log "Files: $file_count files, $(du -sh "$work/files" | cut -f1) from $upload_dir"

# ─── Checksums ───────────────────────────────────────────────────────────────
# Hashing every file each day would read the whole folder; a file hard-linked
# to the previous snapshot is the same inode, so its checksum is reused.
declare -A old_sum=() old_inode=()
if [[ -n $previous && -f $backup_dir/$previous/SHA256SUMS ]]; then
  while IFS= read -r line; do
    # Escaped lines (names with \ or newline) are simply hashed again.
    [[ $line == \\* ]] && continue
    old_sum[${line:66}]=${line:0:64}
  done < "$backup_dir/$previous/SHA256SUMS"
  while IFS= read -r -d '' entry; do
    old_inode[files/${entry#* }]=${entry%% *}
  done < <(find "$backup_dir/$previous/files" -type f -printf '%i %P\0')
fi
to_hash=()
reused=()
while IFS= read -r -d '' entry; do
  path=files/${entry#* }
  inode=${entry%% *}
  if [[ -n ${old_sum[$path]:-} && ${old_inode[$path]:-} == "$inode" ]]; then
    reused+=("${old_sum[$path]}  $path")
  else
    to_hash+=("$path")
  fi
done < <(find "$work/files" -type f -printf '%i %P\0')
(
  cd "$work"
  if [[ -f db.sql.gz ]]; then sha256sum db.sql.gz; fi
  if (( ${#reused[@]} )); then printf '%s\n' "${reused[@]}"; fi
  if (( ${#to_hash[@]} )); then printf '%s\0' "${to_hash[@]}" | xargs -0 sha256sum; fi
) > "$work/SHA256SUMS"
log "Checksums: SHA256SUMS (${#to_hash[@]} hashed, ${#reused[@]} unchanged)"

mv "$work" "$snapshot"
trap - EXIT
if [[ -n $previous ]]; then
  # du counts hard-linked files once, in the first folder given.
  added=$(du -sh "$backup_dir/$previous" "$snapshot" | tail -n 1 | cut -f1)
  log "Saved: $snapshot ($added new on disk, unchanged files hard-linked to $previous)"
else
  log "Saved: $snapshot ($(du -sh "$snapshot" | cut -f1))"
fi

# ─── Rotation ────────────────────────────────────────────────────────────────
# Keep the newest snapshot of each of the last N days and of the last M ISO
# weeks; the snapshot just made is always kept.
mapfile -t snapshots < <(list_snapshots -r)
declare -A keep=() seen_day=() seen_week=()
keep[$stamp]=1
days=0
weeks=0
for name in "${snapshots[@]}"; do
  day=${name%%_*}
  week=$(date -d "$day" +%G-W%V)
  if [[ -z ${seen_day[$day]:-} ]]; then
    seen_day[$day]=1
    if (( days < keep_daily )); then keep[$name]=1; days=$((days + 1)); fi
  fi
  if [[ -z ${seen_week[$week]:-} ]]; then
    seen_week[$week]=1
    if (( weeks < keep_weekly )); then keep[$name]=1; weeks=$((weeks + 1)); fi
  fi
done
for name in "${snapshots[@]}"; do
  if [[ -z ${keep[$name]:-} ]]; then
    rm -rf "${backup_dir:?}/$name"
    log "Rotation: removed $name"
  fi
done
log "Rotation: ${#keep[@]} snapshots kept, $(du -sh "$backup_dir" | cut -f1) in $backup_dir"

# ─── Off-site copy ───────────────────────────────────────────────────────────
if [[ -n ${BACKUP_REMOTE:-} ]]; then
  # -H keeps the hard links between snapshots; --delete mirrors the rotation.
  rsync -aH --delete --exclude=.lock --exclude='.incomplete-*' "$backup_dir/" "$BACKUP_REMOTE/"
  log "Off-site: copied to $BACKUP_REMOTE"
fi
