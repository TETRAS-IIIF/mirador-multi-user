# IIIF Image server (Cantaloupe)

Optional [Cantaloupe](https://cantaloupe-project.github.io/) server that serves
uploaded images through the [IIIF Image API](https://iiif.io/api/image/3.0/)
(tiles and resized copies), so Mirador no longer downloads whole images.
It is **off by default**: nothing changes until its compose files are added to
`COMPOSE_FILE`. Caddy keeps serving the same files at their current URLs.

| File | Role |
|---|---|
| `Dockerfile` | Image built from the official release zip (version and SHA-256 pinned), on a pinned Eclipse Temurin JRE, run as user `cantaloupe` (uid 8182) |
| `cantaloupe.properties` | Server configuration, mounted read-only: edit, then `docker compose restart cantaloupe` |
| `logback.xml` | Console logging (works around a logging bug of Cantaloupe 5.0.8) |
| `../cantaloupe.yml` | Compose layer: the `cantaloupe` service, upload folder read-only, cache volume |
| `../cantaloupe-port.yml` | Publishes it on `CANTALOUPE_PORT` (dev, or prod without Traefik) |
| `../cantaloupe-traefik.yml` | Traefik router on `CANTALOUPE_HOST` |

## Enable

Dev, in `.env`:

```
COMPOSE_FILE=docker-compose.yml:dev.yml:port.yml:cantaloupe.yml:cantaloupe-port.yml
IIIF_IMAGE_SERVER_URL=http://localhost:8182
CANTALOUPE_PORT=8182
```

Prod behind Traefik, in `.env`:

```
COMPOSE_FILE=docker-compose.yml:prod.yml:traefik.yml:cantaloupe.yml:cantaloupe-traefik.yml
IIIF_IMAGE_SERVER_URL=https://mmu-iiif.your-domain.com
CANTALOUPE_NAME=mmu-iiif
CANTALOUPE_HOST=mmu-iiif.your-domain.com
```

Then `just up --build` (or `docker compose up -d --build cantaloupe`). Check it
with `curl <IIIF_IMAGE_SERVER_URL>/health`.

`IIIF_IMAGE_SERVER_URL` is given to Cantaloupe as `base_uri`, so the `id` in
`info.json` is the public URL. When it is empty, Cantaloupe builds the `id`
from the request (`Host` and `X-Forwarded-*` headers sent by Traefik).

Memory: the JVM heap is set by `CANTALOUPE_JAVA_OPTS` (default
`-Xms128m -Xmx1g`). Large images need more: raise `-Xmx` if the logs show
`OutOfMemoryError`.

## Manifests

When the backend gets `IIIF_IMAGE_SERVER_URL` (set by `cantaloupe.yml`),
manifests created in MMU add an image service to each uploaded image the
server can read, next to the file URL:

```json
"body": {
  "id": "CADDY_URL/<hash>/<file>",
  "type": "Image",
  "format": "image/jpeg",
  "width": 4000,
  "height": 3000,
  "service": [
    { "id": "IIIF_IMAGE_SERVER_URL/iiif/3/<hash>~<file>", "type": "ImageService3", "profile": "level2" }
  ]
}
```

Width and height are read from the file (EXIF orientation applied, as in
`info.json`). WebP files, names with `~` and external images keep the file
URL only. Manifests made before the server was enabled get their services
from a one-off command: see [Migrating existing manifests](#migrating-existing-manifests).

Turning the server off later: Mirador does not fall back on the file URL, so
the images of manifests created while it was on no longer load. Keep the
server running as long as those manifests are used.

## Migrating existing manifests

`just manifests-image-services` adds the image services to the manifests
made before the server was enabled. It runs inside the backend container,
so enable the server first (`IIIF_IMAGE_SERVER_URL` set, `cantaloupe.yml` in
`COMPOSE_FILE`, `just up -d --build`).

What it changes, for the manifests MMU hosts (uploaded or created in MMU;
**linked manifests are never touched**):

- each painting image whose URL is an MMU upload (`CADDY_URL/<hash>/<file>`,
  or an older file server URL given with `--old-base-url`) in a format the
  server reads gets a `service` (`ImageService3` for IIIF 3 manifests; for
  IIIF 2 manifests an Image API 2 service on `/iiif/2/`, which Cantaloupe
  also serves), and its real `width`/`height` when it has none;
- `format: "Image/image/jpeg"` (older MMU) becomes `image/jpeg`;
- the fake thumbnail service of manifests created by older MMU versions is
  replaced with a IIIF 3 thumbnail (`{}` thumbnails are removed).

Ids never change: manifest, canvases, annotations, image URLs. Annotations
keep their targets. Files without a service (WebP, missing or unreadable
file, `~` in the name, images on other servers) are left as they are and
counted in the report.

It also updates the **copies** of those manifests that Mirador keeps:
`manifests[<url>].json` in each project workspace (database) and in each
snapshot's `workspace.json`. Mirador opens a project from that copy, without
fetching the manifest file again: without this step, existing projects would
keep loading whole images. `--manifests-only` skips it.

Steps, from the MMU folder:

1. Back up the database and the upload folder (`just backup` if your
   version has it, else `just mysql_dump` and a copy of `HTTP_FOLDER`).
2. Dry run, nothing written: `just manifests-image-services -v`. Check the
   counts: manifests, projects and snapshots that would change, images
   skipped and why. Add `--old-base-url https://old-files.example.org` for
   each file server URL the instance had before (they stay as they are in
   the manifests; only the service is added).
3. Apply: `just manifests-image-services --apply --check-server`.
   `--check-server` first asks the server for the `info.json` of one image
   and stops before writing anything if it does not answer with the same id
   and size. When the backend cannot reach the public URL (dev:
   `localhost`), give an internal one: `--check-server-url http://cantaloupe:8182`
   (then the id is not compared). `--only <manifest id>` limits the run to
   some manifests, to try it on one first.
4. Check in Mirador: open a project using a migrated manifest. The browser's
   network panel shows `info.json` and tile requests to the image server
   instead of one request for the whole file.
5. Running it again changes nothing (it is idempotent). New manifests are
   created with services already.

Backups go to `logs/iiif-service-backup/` in the backend container
(`LOG_FOLDER` on the host in production, not served publicly):
`files/<hash>/<file>` holds each file as it was before the first run, and
`projects/<id>.json` the project copies before and after. A later run never
overwrites them.

Rollback: `just manifests-image-services --rollback` shows what would be
restored, `--rollback --apply` restores it. Files come back byte for byte.
A file or a project copy changed since the migration (manifest edited,
project saved with a newer copy) is left as it is and reported as an error;
its original stays in the backup folder. Rolling back is needed before
turning the image server off: Mirador does not fall back on the file URL.

The exit code is 1 when a file or project could not be processed (the
others are still processed), 2 on a usage error (for example no
`IIIF_IMAGE_SERVER_URL`). `--help` lists every option.

## URLs and identifiers

Cantaloupe reads the upload folder (`HTTP_FOLDER`, the folder Caddy serves),
mounted read-only at `/images`. An image's identifier is its path in that
folder, `<hash>/<file>`, with the `/` written `~`:

| | URL |
|---|---|
| File on Caddy | `CADDY_URL/<hash>/<file>` |
| Image service (`id` of `info.json`) | `IIIF_IMAGE_SERVER_URL/iiif/3/<hash>~<file>` |
| `info.json` | `IIIF_IMAGE_SERVER_URL/iiif/3/<hash>~<file>/info.json` |
| Whole image | `IIIF_IMAGE_SERVER_URL/iiif/3/<hash>~<file>/full/max/0/default.jpg` |

`<file>` is percent-encoded as one path segment (`encodeURIComponent`):
spaces, `#`, `;`, accents and so on work. IIIF Image API 2 is also served under
`/iiif/2/`.

Why `~` instead of `%2F`: proxies may refuse or decode encoded slashes in
paths. Cantaloupe itself also accepts `<hash>%2F<file>`.

Limits:

- A file name containing `~` cannot be served (Cantaloupe turns every `~`
  into `/`): keep the Caddy URL for those.
- Source formats: JPEG (TurboJPEG), PNG, TIFF, GIF, BMP. **WebP is not
  supported by Cantaloupe 5** (`501 Unsupported source format`): WebP uploads,
  and the `thumbnail.webp` previews, stay on Caddy.
- Files are public, as on Caddy: there is no access control yet.
- `..` in identifiers is refused (404); the folder is mounted read-only.

## Cache

Tiles and `info.json` are cached on disk in the `cantaloupe-cache` named
volume, 30 days (`cache.server.derivative.ttl_seconds`); a daily worker removes
expired entries. Before answering from the cache, Cantaloupe checks that the
source file still exists, so a deleted upload stops being served (404) and its
cached copies are purged.

Purge the whole cache (it is rebuilt on demand):

```
docker compose stop cantaloupe
docker compose rm -f cantaloupe
docker volume rm <project>_cantaloupe-cache
docker compose up -d cantaloupe
```

`<project>` is the compose project name (the folder name by default, see
`docker volume ls`). The admin panel and the HTTP API are disabled, so the
cache cannot be purged over HTTP.

## Backup

Nothing new to back up: Cantaloupe only reads the upload folder, which you
back up as before. Leave the `cantaloupe-cache` volume out of backups: it only
holds copies that are rebuilt on demand.

## Upgrade

Change `CANTALOUPE_VERSION` and `CANTALOUPE_SHA256` (and `JRE_IMAGE` if the
release asks for another Java) in the `Dockerfile`, compare
`cantaloupe.properties` with the release's `cantaloupe.properties.sample` and
`UPGRADING.md`, rebuild, then purge the cache. Once a release fixes
[issue 1007](https://github.com/cantaloupe-project/cantaloupe/issues/1007),
drop `logback.xml` and the `-Dlogback.configurationFile` option.
