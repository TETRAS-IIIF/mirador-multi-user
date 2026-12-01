/***********************************************************
 * Utils constants of MMU Backend
 **********************************************************/

import { resolve } from 'path';

// Absolute path of the folder where uploaded files, created manifests and
// snapshots are stored, one sub-folder per hash. Every read, write and delete
// goes through this constant. In Docker it is /app/upload, where every compose
// layer mounts HTTP_FOLDER, the folder Caddy serves (see docker-compose.yml).
// UPLOAD_FOLDER overrides it (backend run outside Docker, tests).
export const UPLOAD_FOLDER = resolve(process.env.UPLOAD_FOLDER || './upload');

// Absolute path of the folder where the backend writes app.log. In Docker it
// is /app/logs, where every compose layer mounts LOG_FOLDER (a host path, not
// passed to the container). LOG_FOLDER overrides it outside Docker.
export const LOGS_FOLDER = resolve(process.env.LOG_FOLDER || './logs');

// Default snapshot file name
export const DEFAULT_PROJECT_SNAPSHOT_FILE_NAME = 'workspace.json';

export const THUMBNAIL_FILE_SUFFIX = '_thumbnail.webp';

export const MARIA_DB_PORT = 3306;
