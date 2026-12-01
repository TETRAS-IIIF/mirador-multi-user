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
`info.json`). Manifests created before, WebP files, names with `~` and
external images keep the file URL only.

Turning the server off later: Mirador does not fall back on the file URL, so
the images of manifests created while it was on no longer load. Keep the
server running as long as those manifests are used.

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
