#!/usr/bin/env bash
# One-time move of dev uploads from backend/upload into HTTP_FOLDER.
#
# Before, the backend wrote to /app/upload, which in dev is the bind-mounted
# backend/upload source folder, whatever HTTP_FOLDER said. Every compose layer
# now mounts HTTP_FOLDER at /app/upload. When a dev .env sets HTTP_FOLDER to
# another folder, files uploaded before stay in backend/upload and are no
# longer seen by the backend: this script moves them.
#
# Usage: scripts/migrate-dev-uploads.sh [--apply] [http_folder]
#   Without --apply: dry run, prints what would move.
#   http_folder: default HTTP_FOLDER from .env (non-secret key, read alone).
# Never overwrites: an entry already present in HTTP_FOLDER is skipped.
# Files tracked by git in backend/upload are left where they are.
set -euo pipefail

cd "$(dirname "$0")/.."

apply=0
if [[ "${1:-}" == "--apply" ]]; then
  apply=1
  shift
fi

src="backend/upload"
dst="${1:-}"
if [[ -z "$dst" ]]; then
  dst=$(grep -E '^HTTP_FOLDER=' .env 2>/dev/null | tail -n1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' -e 's/\r$//' || true)
fi
if [[ -z "$dst" ]]; then
  echo "HTTP_FOLDER not found: pass it, e.g. scripts/migrate-dev-uploads.sh ./upload" >&2
  exit 1
fi

if [[ ! -d "$src" ]]; then
  echo "No $src folder: nothing to move."
  exit 0
fi

src_abs=$(realpath "$src")
dst_abs=$(realpath -m "$dst")
if [[ "$src_abs" == "$dst_abs" ]]; then
  echo "HTTP_FOLDER is $src itself: nothing to move."
  exit 0
fi

echo "From: $src_abs"
echo "To:   $dst_abs (HTTP_FOLDER)"
((apply)) || echo "Dry run: nothing is moved. Run again with --apply."
echo

if ((apply)) && [[ ! -d "$dst_abs" ]]; then
  mkdir -p "$dst_abs"
fi

moved=0
skipped=0
failed=0
shopt -s nullglob dotglob
for entry in "$src"/*; do
  name=$(basename "$entry")
  if git ls-files --error-unmatch "$entry" >/dev/null 2>&1; then
    echo "  keep (tracked by git) $name"
    continue
  fi
  if [[ -e "$dst_abs/$name" || -L "$dst_abs/$name" ]]; then
    echo "  skip (already in HTTP_FOLDER) $name"
    skipped=$((skipped + 1))
    continue
  fi
  if ((apply)); then
    if mv -n -- "$entry" "$dst_abs/$name"; then
      echo "  moved $name"
      moved=$((moved + 1))
    else
      echo "  FAILED $name"
      failed=$((failed + 1))
    fi
  else
    echo "  would move $name"
    moved=$((moved + 1))
  fi
done

echo
if ((apply)); then
  echo "$moved moved, $skipped skipped, $failed failed."
else
  echo "$moved to move, $skipped skipped."
fi
if ((failed)); then
  echo "Files written by the container may belong to root: run it again with sudo." >&2
  exit 1
fi
if ((skipped)); then
  echo "Skipped entries exist in both folders: compare them by hand." >&2
fi
