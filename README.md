# Mirador multi user

# Table of Contents

- [Mirador Multi User](#mirador-multi-user)
    - [Demo](#demo)
    - [Features](#features)
    - [Installation](#installation)
        - [Installation DEV (Docker)](#installation-dev-docker)
        - [Installation PROD (Docker)](#installation-prod-docker)
            - [Required Environment Variables](#-required-environment-variables)
            - [Core Application Settings](#️-core-application-settings)
            - [Backend Configuration](#-backend-configuration)
            - [SMTP Configuration](#-smtp-configuration)
            - [Authentication Modes](#-authentication-modes)
            - [Database Configuration](#️-database-configuration)
            - [Caddy Server (Static File Hosting)](#-caddy-server-static-file-hosting)
            - [Swagger (API Docs)](#-swagger-api-docs)
            - [Logs](#-logs)
            - [External Dashboard](#-external-dashboard)
            - [Check if all your service are up](#-Check-if-you're-installation-is-ready-to-use-:)
            - [Backups](#backups)
    - [Documentation](#documentation)
        - [Wiki](#wiki)
        - [Roadmap](#Roadmap)
        - [Changelog](#changelog)
    - [Contributing](#contributing)
        - [CLI Tool helper (experimental)](#cli-tool-helper-experimental)
    - [Maintainers](#maintainers)

Mirador Multi user is a project that aims to create a multi-user environment for the Mirador 4 viewer.
Forked from original work of https://github.com/ARVEST-APP/mirador-multi-user

Main additions at (2025-06-05) :

| Features                                | Use cases                                                                                         |
|-----------------------------------------|---------------------------------------------------------------------------------------------------|
| All files type management               | Manage your media collection with any files. Before, it was only supporting image and video file. |
| Advanced project snapshot management    | Create, edit and share snapshots of your Mirador projects                                         |
| Configure tags and templates by project | Configure text templates and available tags in your IIIF annotations                              |
| Advanced admin page                     | Manage seamlessly MMU instance from admin page                                                    |

# Demo

[https://app.mirador-multi-user.com/](https://app.mirador-multi-user.com/).
Contributions, issues report and feedback are welcomed.

If you want custom demo (like specific Mirador plugins or config) please contact us at
mirador-multi-user@tetras-libre.fr

# Presentation website

[https://www.mirador-multi-user.com/](https://www.mirador-multi-user.com/).

# Features

- Multi-user environment
- User management
- Media management
- Collection management

# Installation

## Installation DEV (Docker)

- `git clone git@github.com:TETRAS-IIIF/mirador-multi-user.git`
- `cd mirador-multi-user`
- `cp .env.dev.sample .env`
- `nvm use`
- `cd backend`
- `npm install`
- `cd ../frontend`
- `npm install`
- `cd ..`
- `docker-compose up --build`

The backend creates the database schema on its first start, and applies new migrations at every start (see [Database migrations](#database-migrations)).

Now you can access (all ports can be customized in the .env file) :

- frontend to [http://localhost:4000](http://localhost:4000)
- backend to [http://localhost:3000/api](http://localhost:3000/api)
- Database to `http://localhost:3306` For DBeaver or other DB client
- Caddy to [http://localhost:9000](http://localhost:9000)

## Installation PROD (Docker + Traefik as an application proxy on your server)

1. `git clone git@github.com:TETRAS-IIIF/mirador-multi-user.git`
2. `cd mirador-multi-user`
3. `just new-instance`: asks for the domain, the instance name, the administrator and SMTP settings, derives the host and router names, generates the secrets, and writes `.env` (readable by its owner only). `just check-env` checks it again at any time, printing key names only. It also compares it with the sample matching its `COMPOSE_FILE` (`.env.prod.sample` with `prod.yml`, else `.env.dev.sample`; `just check-env .env <sample>` to choose): keys added to the sample since, and keys no sample knows (typos, removed settings), are listed as warnings. Run it after an update.
4. Optional settings (OpenID Connect, YouTube, upload limits…) are in `.env` with their defaults; see [ENVIRONMENT.md](ENVIRONMENT.md).


5. `docker-compose up --build`

The backend creates the database schema on its first start, and applies new migrations at every start (see [Database migrations](#database-migrations)).

### Database migrations

Migrations are committed in `backend/src/migrations` and run when the backend starts (`DB_MIGRATIONS_RUN=false` turns that off).

- Changing an entity: `just migration create <name>`, review the generated file, commit it with the change. CI fails when the entities and the migrations disagree.
- `just migration check` shows what differs between the database and the code; the backend also logs a warning at startup when they differ.
- **Existing instance, once, when upgrading to this version** (it had its own uncommitted migrations): after `just up --build -d`, run `just migration check`. If it lists changes, make a dump (`just mysql_dump`), then `just migration sync`: it shows the SQL, warns about anything dropped, and applies it after confirmation.
- **Published snapshots** are stored in the database. Snapshots published earlier are files: they keep working, and `just snapshots-move-to-db` moves them (dry run first, see [docs/SNAPSHOTS.md](docs/SNAPSHOTS.md)).

### Check that the instance works

Once `docker compose ps` shows every service healthy:

- `just smoke` checks the instance from outside with curl, using the URLs of `.env`:
  - every service answers, over valid HTTPS;
  - the frontend was built with this backend's, files' and assistant's URLs (`VITE_*` values are fixed at build time);
  - the backend reaches its database;
  - CORS is set up.
  With `SMOKE_MAIL=... SMOKE_PASSWORD=... just smoke` it also logs in with that account. It exits non-zero when a check fails.
- `just smoke-browser https://mmu.example.org` does the same in Firefox with Playwright: the app loads without errors, a login method is shown, and, with `SMOKE_MAIL`/`SMOKE_PASSWORD`, the account logs in and sees its projects. It is read-only.

### Check if you're installation is ready to use :

See wiki page there : https://github.com/TETRAS-IIIF/mirador-multi-user/wiki/Admin-manual#post-deployment-checks

### Backups

`just backup` (or `backup.sh` from cron) saves the database and the upload folder into dated snapshots with daily/weekly rotation and an optional off-site copy. Setup and the restore procedure: [docs/BACKUP.md](docs/BACKUP.md).

# Logs

Mirador Multi User provides logging for both the backend and Caddy server.

## Backend Logs

The backend prints its logs to the container output and, filtered by `LOG_LEVEL`, appends them to `app.log` in the
folder set by `LOG_FOLDER` (mounted at `/app/logs` in the backend container). Admins can also download `app.log` from
the admin settings.

| Key          | Description                                                | Values                                     |
|--------------|------------------------------------------------------------|--------------------------------------------|
| `LOG_LEVEL`  | Log verbosity (0=ERROR, 1=WARN, 2=DEBUG, 3=LOG, 4=VERBOSE) | `0` to `4`                                 |
| `LOG_FOLDER` | Host folder holding the backend's `app.log`                | `./backend/logs` (dev), `./logs` (prod)    |

To view logs:

```bash
just backend_logs -f
tail -f ./logs/app.log
```

For production environments, logs can also be redirected to a file or managed by external logging solutions (e.g.,
journald, ELK stack).

## Caddy Logs

Caddy logs to its container output (`docker compose logs -f caddy`). To write them to files, add a `log` directive to
`caddy/Caddyfile` and mount a host folder in the `caddy` service.

# Testing

Mirador Multi User utilise :

- [Playwright](https://playwright.dev/) pour les tests end-to-end (E2E)
- [Vitest](https://vitest.dev/) pour les tests unitaires et d'intégration

### Commandes disponibles

#### Tests Unitaires (Vitest)

| Commande             | Description                                                              |
|----------------------|--------------------------------------------------------------------------|
| `npm test`           | Exécute les tests unitaires avec Vitest (mode watch)                     |
| `npm run test:ci`    | Exécute les tests unitaires avec couverture de code (mode CI)            |

#### Tests End-to-End (Playwright)

| Commande                 | Description                                                             |
|--------------------------|-------------------------------------------------------------------------|
| `npm run test:e2e`       | Exécute les tests E2E en mode **light** (Firefox uniquement)            |
| `npm run test:e2e:full`  | Exécute les tests E2E en mode **full** (Chromium, Firefox, WebKit)      |
| `npm run test:e2e:ci`    | Exécute les tests E2E optimisés pour la CI (mode light par défaut)      |
| `npm run test:e2e:ui`    | Lance l'interface graphique Playwright pour exécuter/déboguer les tests |
| `npm run test:report`    | Ouvre le rapport HTML des tests E2E dans le navigateur                  |
| `npm run test:e2e:debug` | Exécute les tests E2E en mode debug (avec interface graphique)          |
| `npm run test:e2e:trace` | Exécute les tests E2E avec traçage activé (pour analyse approfondie)    |

# Maintainers

- Tetras Libre SARL (https://tetras-libre.fr), french company specialized in free software and open source.
- mirador-multi-user@tetras-libre.fr
