# Mirador Multi User — task runner (replaces the former cli.sh)
# Run `just` or `just --list` to see available recipes.

set shell := ["bash", "-cu"]

compose := `command -v docker-compose >/dev/null 2>&1 && echo docker-compose || echo "docker compose"`

frontend_service := "frontend"
backend_service := "backend"
db_service := "db"
# Database name from .env, only used to name dump files
database := `grep -E '^DB_DATABASE=' .env 2>/dev/null | cut -d= -f2- | sed -e 's/^ *//' -e 's/ *$//' -e 's/\r$//' || true`
dump_path := "dumps"
# Credentials are read inside the db container from the MARIADB_* variables docker compose
# set from .env (single-quoted so the host shell never parses the password).
mariadb := "sh -c 'exec mariadb -u\"$MARIADB_USER\" -p\"$MARIADB_PASSWORD\" \"$MARIADB_DATABASE\"'"
# --single-transaction: a consistent copy without locking the tables (all InnoDB),
# so the app keeps saving while a backup runs. --add-drop-database: restoring gives
# back exactly the dump, without tables a newer version created since.
mariadb_dump := "sh -c 'exec mariadb-dump --single-transaction --add-drop-database --databases \"$MARIADB_DATABASE\" -u\"$MARIADB_USER\" -p\"$MARIADB_PASSWORD\"'"
# TypeORM CLI in the backend container: the TypeScript sources with ts-node in
# dev, the compiled data source in the production image (no sources, no ts-node).
typeorm := "sh -c 'if [ -d src ]; then exec npm run --silent typeorm -- -d ./src/config/dataSource.ts \"$@\"; else exec node node_modules/typeorm/cli.js -d dist/config/dataSource.js \"$@\"; fi' typeorm"
typeorm_check := "migration:generate ./src/migrations/check --dryrun --check"

[private]
default:
    @just --list --unsorted

# ─── Deployment and maintenance ──────────────────────────────────────────────

# Create .env for a new production instance: a few questions, secrets generated
[group('deploy')]
new-instance:
    @scripts/new-instance.sh

# Check .env without printing values: missing keys, sample placeholders, short secrets, keys missing from the sample (or unknown)
[group('deploy')]
check-env file=".env" sample="":
    @scripts/check-env.sh {{ file }} {{ sample }}

# Check a deployed instance from outside with curl (URLs from the env file). SMOKE_MAIL/SMOKE_PASSWORD: log in too
[group('deploy')]
smoke file=".env":
    @scripts/smoke.sh {{ file }}

# Check a deployed instance in a real browser (needs the frontend's npm packages and Playwright's Firefox)
[group('deploy')]
smoke-browser url:
    cd frontend && SMOKE_DEPLOY=1 PLAYWRIGHT_BASE_URL={{ url }} npx playwright test tests/e2e/deploy --project=firefox

# Dev only, once: move uploads left in backend/upload into HTTP_FOLDER (dry run unless --apply)
[group('deploy')]
migrate_dev_uploads *args:
    @scripts/migrate-dev-uploads.sh {{ args }}

# Start Docker services
[group('deploy')]
up *args:
    {{ compose }} up {{ args }}

# Stop all Docker services
[group('deploy')]
down:
    {{ compose }} down

# Restart specified Docker services
[group('deploy')]
restart *services:
    {{ compose }} restart {{ services }}

# Remove Docker image(s)
[group('deploy')]
rmi +images:
    docker rmi {{ images }}

# Prepend new commits (main branch only) to CHANGELOG.md
[group('deploy')]
changelog:
    #!/usr/bin/env bash
    set -euo pipefail
    if [[ $(git rev-parse --abbrev-ref HEAD) != "main" ]]; then
      echo "Not on main, skipping changelog update."
      exit 0
    fi
    commits=$(git log --date=short --pretty=format:"%ad|%s|%h")
    declare -A existing
    for hash in $(grep -oE '\([a-f0-9]{7,}\)' CHANGELOG.md | tr -d '()'); do
      existing["$hash"]=1
    done
    new_section=""
    while IFS='|' read -r date subject hash; do
      if [[ -z "${existing[$hash]:-}" ]]; then
        if [[ -z "$new_section" ]]; then
          new_section="## Changelog update ($(date +%Y-%m-%d))\n"
        fi
        new_section+="- $subject ($hash)\n"
      fi
    done <<< "$commits"
    if [[ -n "$new_section" ]]; then
      { echo -e "$new_section"; echo ""; cat CHANGELOG.md; } > CHANGELOG.tmp
      mv CHANGELOG.tmp CHANGELOG.md
      echo "Changelog updated."
    else
      echo "No new commits to add."
    fi

# Dump the database, pull, build, then restart the app services; the database keeps running (see docs/UPDATE.md)
[group('deploy')]
update_prod:
    #!/usr/bin/env bash
    set -uo pipefail
    log() { printf "%s\n" "$1" | tee -a deploy-history.md; }
    ask() { local a; read -r -p "$1 (y/n) " a; [[ "$a" =~ ^[Yy] ]]; }
    stop() { log "ERROR: $1"; exit 1; }

    log "********************************"
    log "Check for update at $(date '+%F_%H:%M:%S')"
    log "Current branch: $(git branch --show-current)"
    log "Last commit before update:"
    log "$(git log -1)"
    echo "Checking for updates..."

    git fetch origin main || stop "could not fetch the updates. Nothing changed."
    previous=$(git rev-parse HEAD)
    if [[ "$previous" == "$(git rev-parse origin/main)" ]]; then
      log "No updates found. Exiting"
      exit 0
    fi

    log "Updates found"
    if ! ask "Confirm update?"; then
      log "Update cancelled by user"
      exit 0
    fi

    # Migrations only change the database: the uploaded files stay as they are.
    mkdir -p {{ dump_path }}
    dump="{{ dump_path }}/before-update_$(date +%Y%m%d_%H%M%S).sql.gz"
    echo "Dumping the database..."
    {{ just_executable() }} compose='{{ compose }}' mysql_dump "$dump" || stop "the database dump failed. Nothing changed."
    log "Database saved in $dump"

    rollback() {
      log "To go back to the previous version:"
      log "  git checkout $previous"
      log "  {{ compose }} stop {{ backend_service }}"
      log "  just mysql_restore $dump    # loses what was saved since the update"
      log "  just up --build -d"
    }

    echo "Updating..."
    git pull || stop "git pull failed. The services still run the previous version."
    log "Update complete. Last commit after update:"
    log "$(git log -1)"

    if ! ask "Rebuild and restart services?"; then
      log "Skipping rebuild and restart of services."
      exit 0
    fi

    # The running services are only replaced once every image is built.
    log "Building..."
    {{ compose }} build || stop "the build failed. The services still run the previous version."

    # The database is recreated only if its own definition changed. The others
    # always are: some read configuration files mounted from this folder.
    log "Restarting services..."
    services=$({{ compose }} config --services | grep -vx '{{ db_service }}')
    if {{ compose }} up -d --wait --wait-timeout 300 {{ db_service }} &&
      {{ compose }} up -d --wait --wait-timeout 900 --force-recreate $services; then
      log "Services restarted and healthy."
    else
      {{ compose }} ps
      rollback
      stop "a service did not become healthy. See 'just backend_logs'."
    fi

    # Migrations run when the backend starts; this only reports leftovers.
    if {{ compose }} exec -T {{ backend_service }} {{ typeorm }} {{ typeorm_check }} >/dev/null 2>&1; then
      log "Database schema matches the code."
    else
      log "WARNING: the database schema differs from the code. See 'just migration check'."
    fi
    log "Update process completed. Check the instance with 'just smoke'."
    rollback

# Add IIIF image services (Cantaloupe) to existing manifests. Dry run unless --apply; see cantaloupe/README.md
[group('deploy')]
manifests-image-services *args:
    {{ compose }} exec -T {{ backend_service }} npm run --silent manifests:add-image-services -- {{ args }}

# Write the metadata saved in MMU into existing hosted manifests. Dry run unless --apply; --rollback --apply undoes it
[group('deploy')]
manifests-write-metadata *args:
    {{ compose }} exec -T {{ backend_service }} npm run --silent manifests:write-metadata -- {{ args }}

# Copy snapshots still stored as files (upload/<hash>/workspace.json) into the database. Dry run unless --apply; --delete-files later; see docs/SNAPSHOTS.md
[group('deploy')]
snapshots-move-to-db *args:
    {{ compose }} exec -T {{ backend_service }} npm run --silent snapshots:move-to-db -- {{ args }}

# Back up the database and the upload folder with rotation (see docs/BACKUP.md)
[group('deploy')]
backup:
    @./backup.sh

# ─── Shell access and logs ───────────────────────────────────────────────────

# Open a shell in the frontend container
[group('shell')]
frontend_bash:
    {{ compose }} exec {{ frontend_service }} /bin/sh

# Show logs for frontend
[group('shell')]
frontend_logs *args:
    {{ compose }} logs {{ args }} {{ frontend_service }}

# Open a shell in the backend container
[group('shell')]
backend_bash:
    {{ compose }} exec {{ backend_service }} /bin/sh

# Show logs for backend
[group('shell')]
backend_logs *args:
    {{ compose }} logs {{ args }} {{ backend_service }}

# ─── Database management ─────────────────────────────────────────────────────

# Open bash in the database container
[group('db')]
db_bash:
    {{ compose }} exec {{ db_service }} bash

# Show logs for database
[group('db')]
db_logs *args:
    {{ compose }} logs {{ args }} {{ db_service }}

# Migrations live in backend/src/migrations and run when the backend starts.
#   create <name>  new migration from the entity changes (commit it with them)
#   run            apply pending migrations now (the backend also does it at startup)
#   check          show what differs between the database and the code (exit 1 if anything)
#   sync           existing instance only, once: apply that difference, after confirmation
[group('db')]
migration action name="":
    #!/usr/bin/env bash
    set -euo pipefail
    case "{{ action }}" in
      create)
        name="{{ name }}"
        [[ -z "$name" ]] && { echo "Usage: just migration create <name>" >&2; exit 1; }
        {{ compose }} exec {{ backend_service }} npm run typeorm:generate-migration --name="$name"
        echo "Review the file in backend/src/migrations and commit it with the entity change."
        ;;
      run)
        {{ compose }} exec {{ backend_service }} {{ typeorm }} migration:run
        ;;
      check)
        {{ compose }} exec -T {{ backend_service }} {{ typeorm }} {{ typeorm_check }}
        ;;
      sync)
        out=$({{ compose }} exec -T {{ backend_service }} {{ typeorm }} {{ typeorm_check }} 2>&1) && {
          echo "The database already matches the code."; exit 0; }
        # Only the "up" part: what would run (the "down" part always drops).
        up=$(echo "$out" | sed -n '/async up(/,/async down(/p' | grep 'queryRunner.query')
        echo "SQL needed to match the code:"
        echo "$up"
        echo
        if echo "$up" | grep -qiE 'DROP (TABLE|COLUMN|INDEX|FOREIGN KEY)'; then
          echo "WARNING: the SQL above drops something: tables or columns lose their data."
          echo "Make a dump first (just mysql_dump) and check that this is intended."
        fi
        read -r -p "Apply these changes to the database? (y/n) " yn
        [[ "$yn" =~ ^[Yy] ]] || exit 1
        {{ compose }} exec {{ backend_service }} {{ typeorm }} schema:sync
        {{ compose }} exec -T {{ backend_service }} {{ typeorm }} {{ typeorm_check }}
        ;;
      *)
        echo "Unknown migration command: {{ action }} (expected: create <name> | run | check | sync)" >&2
        exit 1
        ;;
    esac

# Open a MariaDB shell
[group('db')]
mysql:
    @{{ compose }} exec {{ db_service }} {{ mariadb }}

# Dump the database (gzip) into dumps/, or into the given file
[group('db')]
mysql_dump out="":
    #!/usr/bin/env bash
    set -euo pipefail
    out="{{ out }}"
    if [[ -z "$out" ]]; then
      mkdir -p {{ dump_path }}
      out="{{ dump_path }}/{{ database }}_$(date +%Y%m%d_%H%M%S).sql.gz"
    fi
    if ! {{ compose }} exec -T {{ db_service }} {{ mariadb_dump }} | gzip > "$out"; then
      rm -f "$out"
      echo "Database dump failed" >&2
      exit 1
    fi
    echo "Dump written to $out"

# Restore the database from a gzipped dump (erases current data)
[group('db')]
mysql_restore file:
    #!/usr/bin/env bash
    set -euo pipefail
    read -r -p "Do you want to restore your database from file '{{ file }}' ? This command will erase your current data. (y/n) " yn
    [[ "$yn" =~ ^[Yy] ]] || exit 0
    # Drops only the sandbox marker mariadb-dump writes on line 1, which some clients
    # refuse. Never filter other lines: they hold user content.
    zcat "{{ file }}" | sed '1{/^\/\*M!999999/d;}' | {{ compose }} exec -T {{ db_service }} {{ mariadb }}
