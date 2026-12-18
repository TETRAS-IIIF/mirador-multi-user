#!/usr/bin/env bash
# Checks that `just mysql_dump` then `just mysql_restore` gives back exactly the
# same data. Runs the real recipes against a throwaway MariaDB container, never
# against this instance's database. Needs docker and just.
#
# Usage: scripts/test-restore.sh
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

image=$(awk '$1 == "image:" && $2 ~ /^mariadb:/ { print $2; exit }' docker-compose.yml)
[[ -n "$image" ]] || { echo "No mariadb image in docker-compose.yml" >&2; exit 1; }
name="mmu-test-restore-$$"
work=$(mktemp -d)
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

echo "Starting $image as $name"
docker run -d --network none --name "$name" -e MARIADB_ROOT_PASSWORD=root \
  -e MARIADB_DATABASE=mmu_restore -e MARIADB_USER=mmu -e MARIADB_PASSWORD=mmu \
  "$image" >/dev/null

# Stands in for `docker compose`: `exec -T db <command>` runs in our container.
cat > "$work/compose" <<EOF
#!/usr/bin/env bash
[[ "\$1 \$2 \$3" == "exec -T db" ]] || { echo "unexpected call: \$*" >&2; exit 1; }
shift 3
exec docker exec -i "$name" "\$@"
EOF
chmod +x "$work/compose"

sql() { docker exec -i "$name" mariadb --default-character-set=utf8mb4 -ummu -pmmu mmu_restore "$@"; }

# The image starts a temporary server first, without network: wait for TCP.
ready=0
for _ in $(seq 60); do
  if docker exec "$name" mariadb -h127.0.0.1 -ummu -pmmu mmu_restore -e 'SELECT 1' >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
[[ $ready == 1 ]] || { echo "MariaDB did not start" >&2; exit 1; }

# Text that looks like the comments mariadb-dump writes, in the middle and at
# the end of a table, and at the start of a line inside a value.
sql <<'EOF'
CREATE TABLE note (id INT PRIMARY KEY, body LONGTEXT NOT NULL) DEFAULT CHARSET = utf8mb4;
INSERT INTO note VALUES
  (1, 'plain'),
  (2, 'middle /*M here'),
  (3, 'first line\n/*M!999999\\- enable the sandbox mode */\nlast line'),
  (4, 'é 漢字 🎬 "quotes" \\ backslash'),
  (5, 'last row /*M!100616 here */');
EOF

rows() { sql --batch --skip-column-names -e 'SELECT id, HEX(body) FROM note ORDER BY id'; }
rows > "$work/before"

just compose="$work/compose" mysql_dump "$work/dump.sql.gz"
# What an update that has to be undone leaves behind: changed data, new tables.
sql -e "DELETE FROM note WHERE id < 3; CREATE TABLE added_since (id INT)"
if ! just compose="$work/compose" mysql_restore "$work/dump.sql.gz" <<< y; then
  echo "FAILED: mysql_restore exited with an error" >&2
  exit 1
fi
rows > "$work/after"

if ! diff "$work/before" "$work/after"; then
  echo "FAILED: the restored rows differ from the original ones" >&2
  exit 1
fi
if [[ "$(sql --batch --skip-column-names -e 'SHOW TABLES')" != note ]]; then
  echo "FAILED: a table created after the dump is still there" >&2
  exit 1
fi
echo "OK: $(wc -l < "$work/after") rows restored unchanged"
