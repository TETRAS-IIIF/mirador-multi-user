#!/bin/sh
# Entrypoint of the production backend image.
#
# The application runs as the unprivileged `node` user (uid 1000). Upload and
# log folders are host folders mounted into the container, and the files that
# older images wrote there belong to root, so `node` could not add files to
# them. When the container starts as root, give whatever is not already owned
# by `node` in those folders to `node` (only those files are touched, so later
# starts are quick), then drop to `node`. Started with another user
# (`user:` in compose), it runs the command as is.
set -e

if [ "$(id -u)" = "0" ]; then
    for dir in /app/upload /app/logs /upload /logs; do
        if [ -d "$dir" ]; then
            find "$dir" ! -user node -exec chown -h node:node {} + ||
                echo "mmu-entrypoint: could not give $dir to node, uploads may fail" >&2
        fi
    done
    exec su-exec node "$@"
fi

exec "$@"
