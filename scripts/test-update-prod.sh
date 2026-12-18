#!/usr/bin/env bash
# Checks what `just update_prod` does, step by step, when all goes well and when
# a step fails. Runs the real recipe in a throwaway git clone with a fake
# `docker compose` that only records its calls: no container, no server.
#
# Usage: scripts/test-update-prod.sh
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

justfile=$PWD/justfile
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.org
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.org
failed=0

# Fails at the step named in FAIL_AT, records every call.
cat > "$work/compose" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$CALLS"
case "$*" in
  *mariadb-dump*) [[ "$FAIL_AT" == dump ]] && exit 1; echo "-- dump" ;;
  build) [[ "$FAIL_AT" == build ]] && exit 1 ;;
  "config --services") printf 'db\nbackend\nfrontend\ncaddy\n' ;;
  "up "*--force-recreate*) [[ "$FAIL_AT" == up ]] && exit 1 ;;
esac
exit 0
EOF
chmod +x "$work/compose"

# run <name> <fail at> <answers>: a fresh server one commit behind its origin.
run() {
  name=$1
  dir=$work/${1// /-}
  mkdir -p "$dir"
  git init -q -b main "$dir/origin"
  cp "$justfile" "$dir/origin/justfile"
  printf 'dumps/\ndeploy-history.md\n' > "$dir/origin/.gitignore"
  git -C "$dir/origin" add -A && git -C "$dir/origin" commit -q -m old
  git clone -q "$dir/origin" "$dir/server"
  before=$(git -C "$dir/server" rev-parse HEAD)
  [[ "$name" == "no update" ]] || git -C "$dir/origin" commit -q --allow-empty -m new
  export CALLS=$dir/calls FAIL_AT=$2
  : > "$CALLS"
  status=0
  (cd "$dir/server" && printf '%b' "$3" | just compose="$work/compose" update_prod) \
    > "$dir/output" 2>&1 || status=$?
  pulled=no
  [[ "$(git -C "$dir/server" rev-parse HEAD)" == "$before" ]] || pulled=yes
}
check() {
  if eval "$2"; then
    echo "  ✓ $name: $1"
  else
    echo "  ✗ $name: $1"
    sed 's/^/      /' "$dir/output" "$CALLS"
    failed=1
  fi
}
called() { grep -q -- "$1" "$CALLS"; }
line() { grep -n -- "$1" "$CALLS" | head -1 | cut -d: -f1; }

run "no update" none ''
check "does nothing" '[[ $status == 0 && ! -s $CALLS ]]'

run "refused" none 'n\n'
check "does nothing" '[[ $status == 0 && $pulled == no && ! -s $CALLS ]]'

run "success" none 'y\ny\n'
check "succeeds and pulls" '[[ $status == 0 && $pulled == yes ]]'
check "saves the database first" '[[ $(line mariadb-dump) == 1 ]] && ls "$dir"/server/dumps/before-update_*.sql.gz >/dev/null'
check "builds before restarting" '(( $(line "^build$") < $(line "^up ") ))'
check "never stops everything" '! called "^down"'
check "does not force the database to restart" '! grep -- --force-recreate "$CALLS" | grep -qw db'
check "recreates the other services" 'called "--force-recreate backend frontend caddy"'
check "says how to go back" 'grep -q "git checkout $before" "$dir/output"'

run "dump fails" dump 'y\ny\n'
check "stops before any change" '[[ $status != 0 && $pulled == no ]] && ! called "^up " && ! called "^build"'

run "build fails" build 'y\ny\n'
check "leaves the services running" '[[ $status != 0 ]] && ! called "^up "'

run "unhealthy" up 'y\ny\n'
check "fails and says how to go back" '[[ $status != 0 ]] && grep -q "git checkout $before" "$dir/output" && grep -q "mysql_restore dumps/before-update_" "$dir/output"'

exit $failed
