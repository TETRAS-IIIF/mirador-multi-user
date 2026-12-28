# Mirador multi user

Available environment variables for Mirador Multi User. These can be set in the `.env` file before launching the application.

We provide suitable dev config in `.env.dev.sample` and production config in `.env.prod.sample`. You can copy the one you need and customize it with your own values. Do NOT commit secrets to the repository.

---

## Quick checklist

- Copy one of the sample files (`.env.dev.sample` or `.env.prod.sample`) to `.env` and edit values.
- Ensure secrets (JWT, DB password, OIDC client secret, SMTP password) are set in `.env` and never committed.
- For production, make sure `JWT_SECRET`, `JWT_EMAIL_VERIFICATION_TOKEN_SECRET`, `DB_PASS` and `DB_ROOT_PASSWORD` are set and strong. `just new-instance` generates them; `just check-env` checks them.
- At startup the backend refuses to start without `DB_HOST`, `DB_USER`, `DB_PASS`, `DB_DATABASE` or `JWT_SECRET`, and warns about missing settings that would break a feature later (e-mail, OpenID Connect).

---

### Docker / Compose & runtime

These variables control how the project is launched and what ports are used in local (non-Traefik) setups.

| Key | Description | Example / Default |
|---|---:|---|
| `COMPOSE_FILE` | Which compose files to load (dev/prod variants) | `docker-compose.yml:dev.yml:port.yml` (dev) |
| `RESTART` | Docker restart policy for containers | `no` (dev) / `always` (prod) |
| `PORT` | Frontend port (only used without Traefik) | `4000` |
| `BACKEND_PORT` | Backend port (only used without Traefik) | `3000` |
| `CADDY_PORT` | Local Caddy port (only used without Traefik) | `9000` |

Published ports per compose file:

| File | Publishes |
|---|---|
| `port.yml` | frontend `PORT`, backend `BACKEND_PORT`, Caddy `CADDY_PORT` on all interfaces; MariaDB `DB_EXPOSE_PORT` on `127.0.0.1` only |
| `dev.yml` | Node inspector `9229` on `127.0.0.1` only (dev only: production runs `nest start` without `--inspect`) |
| `expose-maria-db.yml` | MariaDB `DB_EXPOSE_PORT` on `127.0.0.1` only (with `traefik.yml`, which publishes nothing) |
| `traefik.yml` | nothing: Traefik routes to the containers |

---

### HTTP / Hosting

| Key | Description | Default / Example |
|---|---:|---|
| `HTTP_PROTOCOL` | Protocol used by services when not behind Traefik | `http` (dev) / `https` (prod) |
| `NAME` | Instance short name (used with Traefik) | `mmu` (prod sample) |
| `HOST` | Public URL of the frontend | `localhost:4000` (dev) / `mmu.your-domain.com` (prod) |
| `BACKEND_NAME` | Internal name for the backend container | `mmu-backend` (prod sample) |
| `BACKEND_HOST` | Public URL of backend | `localhost:3000` (dev) / `mmu-backend.your-domain.com` (prod) |
| `CADDY_NAME` | Internal name for the Caddy container | `mmu-caddy` (prod sample) |
| `CADDY_HOST` | Public URL of Caddy | `localhost:9000` (dev) / `mmu-caddy.your-domain.com` (prod) |

---

### Shared / Platform info

| Key | Description | Default / Example |
|---|---:|---|
| `INSTANCE_SHORT_NAME` | Short name for display purposes | `MMU` |
| `INSTANCE_NAME` | Full instance name | `Mirador Multi User` |

---

### Backend configuration

| Key | Description | Default / Example |
|---|---:|---|
| `LOG_LEVEL` | 0=ERROR, 1=WARN, 2=DEBUG, 3=LOG, 4=VERBOSE | `2` (dev), `0` (prod) |
| `LOG_FOLDER` | Backend log folder on the host: the backend writes `app.log` there (mounted at `/app/logs`); the admin "download logs" button serves that file. Absolute, or relative starting with `./`. Outside Docker, the folder the backend writes to | `./backend/logs` (dev), `./logs` (prod sample) |
| `MAX_API_PAYLOAD_SIZE` | Max JSON payload size (in MB) | `50` |
| `SALT` | Bcrypt salt rounds for password hashing | `10` |
| `MAX_UPLOAD_SIZE` | Max file upload size (in MB), default of the admin setting of the same name. Enforced while the file is received (413 above it), for media and manifest uploads | `5` |
| `PASSWORD_MIN_LENGTH` | Minimum number of characters of a new password (sign-up, account created by an admin, password change, password reset). Passwords are also limited to 72 bytes (bcrypt limit) and must differ from the email. Only checked when a password is set: existing accounts with shorter passwords still log in. The forms read it from `GET /settings` | `12` |
| `MANIFEST_VALIDATION` | IIIF check of the manifests MMU stores (creation from media, upload, JSON edit); linked manifests and reads are never checked. `off`: no check. `warn`: saved as before, the problems (`validation: { valid, version, issues }`) are added to the answer. `reject`: refused with a 400 (same `validation` in the body) when there is an error, saved when there are only warnings. Any other value counts as `warn`. `POST /link-manifest-group/manifest/validate` checks without saving, whatever the mode; `POST /link-manifest-group/manifest/creation/preview` returns the manifest a creation would write, with its check, without saving (the creation wizard's preview). Read at runtime: restart the backend | `warn` |
| `ALLOW_CREATE_USER` | Enable/disable public sign-up. Initial value of the `ALLOW_NEW_USER` setting (later changed in the admin panel). The backend refuses sign-up (403) unless both `ALLOW_NEW_USER` and `CLASSIC_AUTHENTICATION` are `true`; admins can still create accounts | `true` |
| `ALLOW_YOUTUBE_MEDIA` | Allow adding YouTube videos as media | `true` |
| `ALLOW_PEERTUBE_MEDIA` | Allow adding PeerTube videos as media | `true` |
| `ALLOW_PUBLISH` | Initial value of the `ALLOW_PUBLISH` setting, used only when the setting doesn't exist yet (later changed on the admin settings page). Only `true` turns publishing on. When off, creating or renaming a snapshot answers 403, the snapshot UI (generate entry, share links, embed code) is hidden and the public `/mirador/...` page says publishing is disabled; deleting snapshots still works and nothing is deleted. Snapshots are stored in the database and served by the backend (`GET /snapshots/:hash`), which answers 404 while publishing is off; snapshots published before that change stay as `workspace.json` files, reachable on the file server (Caddy), until they are moved (see [docs/SNAPSHOTS.md](docs/SNAPSHOTS.md)) | `true` |
| `EXPLORE_ENABLED` | Initial value of the `EXPLORE_ENABLED` setting (public Explore page), used only when the setting doesn't exist yet (later changed on the admin settings page). Explore is off whenever `ALLOW_PUBLISH` is off | `false` |
| `SNAPSHOT_MAX_SIZE_MB` | Largest snapshot (workspace JSON with its annotations) stored in the database, in MB. A larger one is refused with a 413 and a clear message. Keep it below MariaDB's `max_allowed_packet` (16 MB by default): raise both together. Any value that isn't a positive number gives the default. Read at each publish | `15` |
| `UPLOAD_FOLDER` | Folder where the backend stores uploads, created manifests and snapshots. Only for a backend run outside Docker or in tests: Docker Compose does not pass it, the image uses `/app/upload`, where `HTTP_FOLDER` is mounted | `<working directory>/upload` |

Security / auth-related variables (secrets) — do NOT commit these:

| Key | Description | Notes |
|---|---:|---|
| `JWT_SECRET` | Secret used to sign authentication tokens | REQUIRED for production; set a strong secret in `.env` (masked in docs) |
| `JWT_EMAIL_VERIFICATION_TOKEN_SECRET` | Secret used to sign email verification tokens | REQUIRED for production |
| `SESSION_SECRET` | Session secret (used for OIDC/session security) | Set when using sessions / OIDC |

### Login tokens

Login tokens (JWT) are sent by the frontend as `Authorization: Bearer`, and by the assistant backend (mmu-agents-backend) with the user's token for the length of a conversation. Read by the backend at runtime: restart the backend after changing them, no frontend rebuild.

| Key | Description | Default |
|---|---:|---|
| `JWT_EXPIRES_IN` | Lifetime of login tokens: a number of seconds (`3600`) or a number with a unit `s`, `m`, `h`, `d`, `w` (`8h`, `7d`). Empty or invalid: `24h` (the backend warns at startup) | `24h` |
| `TOKEN_VERSION_CACHE_SECONDS` | How long each backend process reuses the result of the revocation check below before reading the user again. `0`: read on every request | `30` |
| `LOGIN_HISTORY_SIZE` | Number of successful logins (password and OIDC) kept per user and shown in the settings page, Security tab. `0`: none recorded (the existing history stays until the account is deleted). At most `200` | `20` |

How revocation works:

- Every user has a `tokenVersion` (database column, `0` at first). Tokens carry it in the `tv` claim; tokens without it (issued before this feature) count as version `0`, so upgrading logs nobody out.
- A password change (profile page or reset link), an email change and the "Log out of all devices" button of the profile page (`POST /auth/logout-all`) raise the version: every login token issued before stops working. Personal access tokens (below) are not affected. After a password or email change from the profile page, the browser that made the change receives a new token and stays logged in.
- Each authenticated request checks the token's version, and that the user still exists and has a confirmed email. Revocations made by the same backend process apply at once; with several backend processes, within `TOKEN_VERSION_CACHE_SECONDS`.
- The admin flag cannot be changed through the API (it is set in the database). After changing it by hand, raise the user's version too: `UPDATE user SET _isAdmin = …, tokenVersion = tokenVersion + 1 WHERE id = …`.
- Recommendation: since revocation now covers the cases above, `JWT_EXPIRES_IN` can stay at `24h`. A shorter lifetime (e.g. `8h`) narrows the window for a stolen token, but logs users out sooner and ends long assistant runs that started with an older token; there is no refresh token yet.

### Realtime events

The backend broadcasts annotation and assistant-run changes over socket.io (same port as the REST API) and logs every event in the `annotation_event` table for catch-up. See [docs/realtime-events.md](docs/realtime-events.md) for the event contract. Clients that do not connect are unaffected: the REST API is unchanged.

| Key | Description | Default |
|---|---:|---|
| `REALTIME_REVALIDATION_SECONDS` | How often each connected socket is re-validated: the token is re-verified (expiry, revocation, subscription) and the rights on every joined project room are re-checked. A revoked or expired token disconnects; a lost read right drops the room. `0` turns the periodic check off (handshake and subscribe checks still apply). Read at each connection | `300` (5 minutes) |

Login history (settings page, Security tab; `GET /users/me/logins`):

- Each successful password or OIDC login stores the date, the method, the browser (`User-Agent`, 255 characters at most) and the client's **network**, not its address: IPv4 truncated to /24 (`203.0.113.0`), IPv6 to /48. The address is `req.ip`, so behind a reverse proxy it depends on `TRUST_PROXY` (see HTTP hardening).
- Only the latest `LOGIN_HISTORY_SIZE` logins of each user are kept; rows are deleted with the account. Impersonation is not recorded.
- Recording never refuses a login: a database error is only logged.

Personal access tokens (settings page, API tab; `/api-tokens` routes), for scripts:

- They start with `mmu_pat_`. Only their SHA-256 is stored (`api_token` table); the token is shown once, at creation. At most 20 per user. Expiry chosen by the user (30, 90, 365 days or never).
- Scope `read` allows `GET`/`HEAD` only; `write` allows every method.
- Accepted only on routes marked `@ApiTokenAccess()` (projects, manifests, media, annotations, metadata, groups, and `GET /auth/profile`); everywhere else, including account, admin, settings, impersonation and the token routes themselves, they get `403` with code `API_TOKEN_NOT_ALLOWED`. An admin's token has no admin powers.
- They are not revoked by a password change or "Log out of all devices": the user revokes them one by one or all at once in the API tab. They are deleted with the account. With `SUBSCRIPTION_CHECK_URL` set, each request through a token checks the subscription like a login token does.
- No setting: the feature needs only the migration `ApiTokens1797000000000`.

---

### HTTP hardening (backend)

Security headers (helmet), CORS, rate limits and proxy trust of the API. All optional: the defaults suit the provided Compose files (Traefik in production).

| Key | Description | Default |
|---|---:|---|
| `API_CORS_ORIGINS` | Extra origins allowed to call the API from a browser, comma-separated. The frontend (`FRONTEND_URL`, i.e. `HTTP_PROTOCOL://HOST`) is always allowed. `*` accepts any origin (the behaviour before this setting existed). Calls without an `Origin` header (server to server, e.g. the assistant backend) are not affected | empty |
| `TRUST_PROXY` | Express `trust proxy`: how many reverse proxies sit in front of the backend, so that `req.ip` is the client's address (taken from `X-Forwarded-For`). `1` = Traefik, `false` = none, or a list of addresses/subnets (`loopback, 172.16.0.0/12`). Wrong value: every client is counted as the proxy and shares one rate limit | `1` |
| `THROTTLE_ENABLED` | `false` turns every rate limit off (load tests, local end-to-end runs) | `true` |
| `THROTTLE_TTL` / `THROTTLE_LIMIT` | Every route: at most `LIMIT` requests per route per `TTL` seconds, per signed-in user (per address when anonymous). Well above what a page load sends | `60` / `300` |
| `AUTH_THROTTLE_TTL` / `AUTH_THROTTLE_LIMIT` | Authentication routes (login, sign-up, forgot/reset password, resend/confirm e-mail, OpenID code exchange, impersonation callback): at most `LIMIT` requests per route per `TTL` seconds, per client address. Then `429 Too Many Requests` | `60` / `20` |

`CORS_ALLOWED_HOSTS` (Caddy, below) only concerns the uploaded files; it does not open the API.

Security headers are helmet's defaults (`X-Content-Type-Options`, `X-Frame-Options`, a same-origin `Content-Security-Policy`, no `X-Powered-By`, ...), except `Cross-Origin-Resource-Policy`, left out because the frontend is usually served from another host than the API (CORS decides who may read responses).

---

### SMTP (Email) configuration — used for account confirmation and password reset

These settings are required if you want email verification / password reset to work. 

| Key | Description | Example / Notes |
|---|---:|---|
| `SMTP_DOMAIN` | SMTP server hostname | `mail.gandi.net` (example) |
| `SMTP_USER` | SMTP username | `mmu@your-domain.fr` or your SMTP login |
| `SMTP_PASSWORD` | SMTP password | Set in `.env` (secret — do NOT commit) |
| `SMTP_PORT` | SMTP port (often 587 or 465) | `587` |
| `SMTP_IGNORE_TLS` | Set to `true` to skip TLS when connecting | `false` |
| `SMTP_SSL` | Use SSL for SMTP | `false` or `true` depending on provider |
| `FROM_MAIL` | Email used as the sender | `mmu@your-domain.fr` |
| `NAME_MAIL` | Display name for sender emails | `Mirador Multi User` |
| `ADMIN_MAIL` | Admin email that receives notifications | `mmu@your-domain.fr` |
| `ERROR_MAIL_DEDUP_MINUTES` | The same internal server error (same route and message) is mailed to `ADMIN_MAIL` at most once per this many minutes; the next mail says how many were skipped | `15` (default) |
| `ERROR_MAIL_MAX_PER_HOUR` | Maximum number of error notification mails per rolling hour, all errors together | `20` (default) |

Error notification mails never contain request headers; passwords, tokens, codes, secrets and keys in the request body or query string are replaced by `[REDACTED]`.

Note: The dev sample has SMTP values empty by default to avoid accidental email sending.

---

### Swagger (API docs)

| Key | Description | Default |
|---|---:|---|
| `SWAGGER_RELATIVE_PATH` | Path where Swagger UI is served | `api` |
| `SWAGGER_TITLE` | Title of the API docs | `Mirador MultiUsers API` |
| `SWAGGER_DESCRIPTION` | Description shown in Swagger | `API Documentation for Mirador MultiUsers (MMU)` |
| `SWAGGER_VERSION` | API version | `0.1` |
| `SWAGGER_ENABLED` | Serve Swagger UI and the OpenAPI document. Empty: on, except when `NODE_ENV=production` (set for the backend by `prod.yml`). `true`/`false` forces it | empty |

---

### External / UI links

| Key | Description |
|---|---:|
| `EXTERNAL_DASHBOARD_URL` | Optional link to external dashboards/tools |
| `ACCOUNT_MANAGEMENT_URL` | Optional link to account management page (e.g., password reset) |
| `ASSISTANT_URL` | Optional URL of the AI assistant stack ([mmu-agents-backend](https://github.com/TETRAS-IIIF/mmu-agents-backend)). Empty: no assistant panel. Build-time: rebuild the frontend image after changing it |

---

### YouTube / media

| Key | Description | Example |
|---|---:|---|
| `YOUTUBE_API_KEY` | API key needed to add YouTube videos as media | (optional) |
| `TZ` | Timezone of the backend process: hour of the daily jobs (`LINK_CHECK_CRON`) and times in the logs and admin mails. Dates in the database are always UTC, whatever this value. | `Europe/Paris` |
| `URL_FETCH_ALLOWED_HOSTS` | Comma-separated hosts (`host` or `host:port`) the backend may fetch from although they resolve to a private, loopback or link-local address. When a user links a media or a manifest by URL, the backend downloads it (type check, thumbnail, manifest check) and refuses internal addresses, so that users cannot make it reach internal services. List here the internal IIIF or media servers of a self-hosted setup. Only exact host names match; redirects to unlisted internal hosts are still refused. MMU's own file server (the exact origin of `CADDY_URL`) is always allowed. | empty (only public hosts), e.g. `iiif.intranet.example,10.0.0.12:8182` |
| `ANNOTATION_TRASH_DAYS` | Days a deleted or rejected annotation stays in the database, out of every page, list and search, so that it can be restored (undo after delete or reject). Older ones are removed for good at startup and every 6 hours. `0` removes them at the next purge. Only annotations already deleted are ever purged. | `30` |
| `MEDIA_TRASH_DAYS` | Days a deleted media stays in the trash: out of every list, search and picker, but restorable (undo after delete), and its file stays on disk, so the URLs already used in manifests keep working. Older ones are removed for good, row and file, at startup and every 6 hours. `0` removes them at the next purge. Only media already deleted are ever purged. | `30` |
| `MEDIA_MAX_INPUT_PIXELS` | Largest image, in pixels (width × height), that the backend reads when a media is uploaded, re-uploaded or linked (thumbnail) and when a manifest is created from uploaded images (size). An image over it is refused with a 422 and a message giving its size and the limit, and nothing is kept. Guards against decompression bombs (a small file that decodes into a huge bitmap). The library's own default (about 268 million pixels, 16383 × 16383) refused large scans; MMU's default is four times larger. Unset, empty or invalid: the default. `0` removes the limit (not advised). | `1000000000` (default) |

---

### Broken link check (optional)

Once a day the backend checks every manifest and media added by link (origin `link`), and the manifests created in MMU that use a linked media. A link that fails `LINK_CHECK_BROKEN_AFTER` daily runs in a row is marked broken: users who can read the item see a warning, and its creator gets one mail (a digest of all their newly broken links), then another when it works again. Admins see every suspect and broken link, with the details, in the admin page.

What a check tells apart: the server does not answer (`unreachable`), it answers with an error (`http_error`, with the HTTP status), it answers something else than a IIIF manifest or a file of the right type (`invalid`), it serves the manifest but its CORS headers don't allow MMU's origin (`cors_blocked`, the browser refuses it), or the manifest is `http://` while MMU is `https://` (`mixed_content`). The CORS and mixed content checks use the origin of `FRONTEND_URL`; without it they are skipped. YouTube videos are checked through YouTube's oEmbed endpoint, PeerTube videos through their instance's API. Requests go through the same protections as media and manifest links (`URL_FETCH_ALLOWED_HOSTS`).

The check runs in the backend process: with several backend replicas, enable it on one only.

| Key | Description | Default |
|---|---|---|
| `LINK_CHECK_ENABLED` | `true` runs the daily check. Off by default: nothing is fetched, no row is written and no mail is sent. Users can still ask for a check of one item. | `false` |
| `LINK_CHECK_CRON` | When the check runs (cron expression, in the backend's timezone, `TZ`). An invalid expression turns the check off and logs an error. | `0 3 * * *` |
| `LINK_CHECK_RETRIES` | Attempts per URL in a run, for errors that may be temporary (timeouts, network errors, 429, 5xx), 30 s then 2 min apart. A 404 or a wrong content is final at once. 1 to 10. | `3` |
| `LINK_CHECK_CONCURRENCY` | Hosts checked at the same time. The URLs of one host are checked one after the other, and once three in a row are unreachable the others of that host get the same result without being fetched. 1 to 50. | `5` |
| `LINK_CHECK_BROKEN_AFTER` | Daily runs failed in a row before a link counts as broken and its owner is told. Before that it is "suspect", shown to admins only. 1 to 30. | `2` |
| `LINK_CHECK_TIMEOUT_MS` | Timeout of one request, in ms. 1000 to 120000. | `15000` |
| `LINK_CHECK_MAILS` | `false`: no mail at all (warnings in the UI only). Each user can also turn them off in their settings. Mails need the SMTP configuration. | `true` |

---

### Authentication modes

You can enable one or both authentication methods.

| Key | Description | Values |
|---|---:|---|
| `OPENID_CONNECTION` | Enable OpenID Connect login. Initial value of the setting of the same name (later changed in the admin panel). While it is not `true`, `GET /auth/oidc/login` and `POST /auth/openid-exchange` answer 404 | `true`/`false` |
| `CLASSIC_AUTHENTICATION` | Enable classic email/password login. Initial value of the setting of the same name (later changed in the admin panel). While it is not `true`, `POST /auth/login` refuses passwords (403) except for admins, so they cannot be locked out; impersonation keeps working | `true`/`false` |

If using OpenID Connect, set these (OIDC values often differ between dev and prod):

| Key | Description |
|---|---:|
| `OIDC_ISSUER` | URL of your OIDC identity provider |
| `OIDC_CLIENT_ID` | OIDC client ID |
| `OIDC_CLIENT_SECRET` | OIDC client secret (secret — do NOT commit) |
| `OIDC_REDIRECT_URI` | Redirect URI for the OIDC callback: the frontend page `<frontend URL>/auth/openId-callback` |
| `OIDC_ALLOWED_REDIRECT_URIS` | Optional, comma-separated. Extra redirect URIs accepted by the login and the code exchange, compared exactly. Empty by default |
| `OIDC_LOGIN_COOKIE_SAMESITE` | Optional. `SameSite` of the login cookie: `lax` (default) or `none`. Use `none` only when the frontend and the backend are on different sites (different registrable domains) |

The `VITE_OIDC_*` build arguments of the frontend are no longer used by the login: the frontend only needs `VITE_BACKEND_URL`.

**Login flow.** The login buttons open `GET /auth/oidc/login` on the backend (optional `?redirect_uri=`, default `OIDC_REDIRECT_URI`, else `FRONTEND_URL` + `/auth/openId-callback`). It generates `state`, `nonce` and a PKCE (S256) verifier, keeps them with the redirect URI in a 10-minute httpOnly `SameSite=Lax` cookie on the backend host (`__Host-mmu_oidc_login`, Secure, when `BACKEND_URL` is HTTPS; `mmu_oidc_login` otherwise), and redirects to the provider. The provider sends the browser back to the frontend callback page, which posts `code`, `state` and `iss` to `POST /auth/openid-exchange` with the cookie (CORS with credentials is allowed for the origins of `FRONTEND_URL` and of the allowed redirect URIs only; other origins keep the previous CORS behaviour). The backend deletes the cookie, checks `state`, `iss` and the ID token `nonce` and sends the verifier with the code. The frontend and backend must be on the same site (e.g. `mmu.example.org` and `mmu-backend.example.org`) for the `Lax` cookie to be sent; otherwise set `OIDC_LOGIN_COOKIE_SAMESITE=none`.

A code that arrives without login cookie (a login started outside MMU, such as the authorization app's `prompt=none` redirect, or an expired cookie) or that fails a check gets `401` with `error: "login_required"` and is not used. The callback page then starts a login from MMU once; with an open provider session this round trip is silent. A guard (one restart per 2 minutes, in sessionStorage) avoids a loop when cookies are blocked.

Both endpoints answer 404 while OIDC login is disabled. They only accept a redirect URI equal to `OIDC_REDIRECT_URI`, to `FRONTEND_URL` + `/auth/openId-callback` (the page the frontend and the authorization app send users back to), or to an entry of `OIDC_ALLOWED_REDIRECT_URIS`; anything else gets 400. A refused code or provider error gets 401.

**Keycloak.** Once this version is deployed, MMU always sends PKCE: you can set "Proof Key for Code Exchange Code Challenge Method" to `S256` in the advanced settings of MMU's client. Do this only if no other application starts logins with that same client without PKCE (the authorization app does, unless it uses its own client): a login it starts would then be refused by Keycloak.

OIDC login matches MMU accounts by email. It opens an existing password account only when the provider marks the email as verified (`email_verified: true` in userinfo or the ID token); otherwise it answers 403. Keycloak sends `email_verified` by default (the `email` client scope, a default scope of every client); it is `true` once the user has verified the address, or when an admin set "Email verified" on the user. Accounts created by OIDC login, and first logins that create a new account, do not need it.

The repository dev `.env` contains a test Keycloak issuer and client id for local testing; replace these when deploying to production.

---

### Subscription check (optional)

Off by default: leave `SUBSCRIPTION_CHECK_URL` empty and every user logs in as before. When it is set, MMU asks an external service whether the user has an active subscription before issuing a login token, for example the authorization app (Stripe paywall) with its internal API enabled (`INTERNAL_API_TOKEN` on that side). Read by the backend at runtime: restart the backend after changing them, no frontend rebuild.

| Key | Description | Default |
|---|---:|---|
| `SUBSCRIPTION_CHECK_URL` | Base URL of the service, reachable from the backend container. MMU calls `GET <url>/internal/subscription-status?email=<user email>` and expects `{"active": true\|false, ...}`. Empty: check off | empty |
| `SUBSCRIPTION_CHECK_TOKEN` | Shared secret sent in the `X-Internal-Token` header; same value as `INTERNAL_API_TOKEN` in the authorization app (secret — do NOT commit) | empty |
| `SUBSCRIPTION_CHECK_FAIL_OPEN` | What to do when the service cannot be reached (network error, timeout of 5 s, error status, unexpected answer) and no answer is known for the user from the last 24 h. `false`: refuse the login (503, "try again later"). `true`: let the user in and log a warning | `false` |
| `SUBSCRIPTION_CHECK_CACHE_SECONDS` | How long an answer is reused for API requests (see below) | `300` |
| `SUBSCRIPTION_PORTAL_URL` | Page where users subscribe or manage their subscription. Shown as a link when login is refused. Empty: message without link | empty |

How it works:

- **Who is checked**: every non-admin user, whatever the login method (OpenID Connect or email/password). Administrators are never checked, nor is a session opened by an administrator through impersonation. The lookup is by email: the user's MMU email must be the one known to the subscription service.
- **At login** the service is always asked (no cache), so a user who just subscribed gets in at once. Refused logins answer `403` with `code: "SUBSCRIPTION_REQUIRED"` and `subscriptionUrl`; the login page and the OpenID Connect callback show the message and the link. No MMU account is created for a refused first OpenID Connect login.
- **During a session**: login tokens last 24 h, so tokens issued while the check is on carry a `subscriptionCheck` claim and each authenticated API request checks it again, using the cached answer. A subscription that ends is therefore enforced within `SUBSCRIPTION_CHECK_CACHE_SECONDS`. The cache is in memory (per backend process, emptied on restart).
- **Service down**: the last answer known for the user (less than 24 h old) is reused. Only users without one fall under `SUBSCRIPTION_CHECK_FAIL_OPEN`. Trade-off: `false` (default) never lets an unpaid user in but blocks logins and new sessions while the service is down; `true` keeps MMU usable during an outage at the cost of free access for that time.
- **Plans**: with `PLANS_ENABLED=true` this check is off and nobody is refused, see [Plans](#plans-optional).
- Turning the check on does not affect tokens issued before (they expire within 24 h); turning it off lifts it at once.

### Plans (optional)

Off by default: no limit for anybody. When on, every user has the Free plan until they pay for another one or an administrator gives them one.

| Key | Description | Default |
|---|---:|---|
| `PLANS_ENABLED` | `true`: users have a plan, which sets the limits below. Replaces the subscription check above | `false` |
| `STRIPE_SECRET_KEY` | Secret key of the Stripe account that sells Pro and Max (secret — do NOT commit), see [Payments](#payments-optional). Empty: nothing is sold, only administrators give plans | empty |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the webhook, given by the setup below (secret — do NOT commit) | empty |

| | Free | Pro | Max |
|---|---|---|---|
| Projects owned | 3 | no limit | no limit |
| Storage (uploaded files, trash included) | 500 MB | 20 GB | 100 GB |
| Largest file (`MAX_UPLOAD_SIZE` applies when lower) | 20 MB | 500 MB | 2 GB |
| Other people reached by sharing | 2 | no limit | no limit |
| Published projects | 1 | no limit | no limit |
| API access (personal access tokens) | no | yes | yes |

- The limits are in `backend/src/plans/plans.ts`. **Raise `MAX_UPLOAD_SIZE`** (and the proxy's own limit) to 2000 for the largest files of Max.
- **A limit only stops something new.** After a downgrade nothing is deleted or hidden: what exists can be used, edited and deleted. API tokens stop working, and work again with a paid plan.
- **Whose plan**: the owner's. Sharing or publishing a project counts for its owner, also when someone else does it. People are counted once: everyone in the user's groups, or in a group that can open one of their projects, manifests or media.
- Administrators have no limit. A refused action answers `402` with `code: "PLAN_LIMIT"`, `limit` and `max`.
- **Given by an administrator**: in the admin panel, on the page of a user, until a date. If the user also pays for a plan, the higher of the two counts.
- The assistant reads the plan from `GET /auth/profile` (`plan`: `free`, `pro`, `max`, or `null` when plans are off) for its own limits.

### Payments (optional)

Users pay on Stripe's own pages, opened from **Settings > Plan & usage**; MMU never sees a card. MMU keeps a copy of each subscription in its database (table `billing`), so limits never wait for Stripe.

**Set up a Stripe account**, first with a test key, then with the live one:

1. Set `STRIPE_SECRET_KEY` and `PLANS_ENABLED=true` in `.env`, then `just up -d`.
2. Run the setup in the backend container (`just backend_bash`): `npm run billing:setup`, or `npm run billing:setup -- --live` with a live key. It creates the products, prices, customer portal and webhook. It can be run again at any time, and must be after a change of the prices in `backend/src/billing/stripe-catalog.ts`; current subscribers keep their old price.
3. Copy the `STRIPE_WEBHOOK_SECRET` it prints to `.env` (it is shown only once), then `just up -d`.
4. In the Stripe Dashboard, **Billing > Revenue recovery > Retries**: when all retries of a payment fail, **cancel the subscription**. This has no API.

On a developer machine Stripe cannot reach the webhook: run `stripe listen --forward-to localhost:3000/billing/webhook` ([Stripe CLI](https://docs.stripe.com/stripe-cli)) and use the secret it prints.

How it works:

- **One subscription per user.** Someone who already has one changes or cancels it in Stripe's customer portal. A change of plan applies at once: the difference is paid, or kept as credit for the next invoices. A cancellation applies at the end of the period.
- **Payment refused**: the plan stays while Stripe tries again (status `past_due`), then the subscription is cancelled and the user is back to Free.
- **Webhook**: `POST <BACKEND_URL>/billing/webhook`, open to the internet and checked by signature. If it is missed, the subscription is read again when the user comes back from Stripe, and every night for those past their period.
- **Account deleted**: its subscription is cancelled first, without refund. If Stripe does not answer, the account is not deleted and the user is asked to try later. The Stripe customer and its invoices are kept.
- **Prices** in € include VAT, prices in $ do not. MMU does not compute taxes.

---

### Database

| Key | Description | Default / Example |
|---|---:|---|
| `DB_USER` | Database username | `mirador` |
| `DB_PASS` | Database password | REQUIRED (set in `.env`; do NOT commit) |
| `DB_ROOT_PASSWORD` | MariaDB `root` password, set only when the database is first created. Keep it different from `DB_PASS`: the app and `just mysql` / `mysql_dump` / `mysql_restore` use `DB_USER`, never root | Empty: falls back to `DB_PASS` (old behaviour, `just check-env` warns). See [Root password](#mariadb-root-password) |
| `DB_DATABASE` | Database name | `multiUsers` |
| `DB_HOST` | Hostname of the database container | `db` |
| `DB_EXPOSE_PORT` | DB port published by `port.yml` or `expose-maria-db.yml`, on `127.0.0.1` only (DBeaver etc. on the same machine, or through an SSH tunnel) | `3306` |
| `DB_MIGRATIONS_RUN` | Apply pending migrations when the backend starts | `true` |

#### MariaDB root password

MariaDB reads `MARIADB_ROOT_PASSWORD` (from `DB_ROOT_PASSWORD`, or `DB_PASS` when it is empty) only when `mariaDB/data` is empty, at the first start. On an existing instance, setting or changing `DB_ROOT_PASSWORD` in `.env` changes nothing in the database: the root password stays `DB_PASS` until you change it by hand. To give root its own password on an existing instance:

1. Open a root shell in the database container, from the MMU folder: `just db_bash`, then `mariadb -uroot -p` and type the current root password (the value of `DB_PASS`).
2. In that shell, set the new password for every root account (list them with `SELECT user, host FROM mysql.user WHERE user = 'root';`):
   ```sql
   ALTER USER 'root'@'%' IDENTIFIED BY 'new-root-password';
   ALTER USER 'root'@'localhost' IDENTIFIED BY 'new-root-password';
   ```
3. Put the same value in `DB_ROOT_PASSWORD` in `.env`, then `just up -d db` so the container's environment matches.

The application, `just mysql`, `just mysql_dump`, `just mysql_restore` and `backup.sh` use `DB_USER` / `DB_PASS` only: they keep working whatever the root password is.

---

### Caddy (static file server used for uploads)

| Key | Description | Default / Example |
|---|---:|---|
| `HTTP_FOLDER` | Upload folder on the host: the backend writes it (mounted at `/app/upload`), Caddy serves it (mounted at `/srv`). Absolute, or relative starting with `./` | `./backend/upload` (dev), `./upload` (prod sample) |
| `CORS_ALLOWED_HOSTS` | `Access-Control-Allow-Origin` sent with every uploaded file and manifest. Keep `*` if manifests and images must load in external IIIF viewers; set one origin (the frontend URL) to restrict it | `*` (accept all) |
| `CADDY_HTTP_PROTOCOL` | HTTP or HTTPS for Caddy | `http` (dev) / `https` (prod) |

Every compose layer mounts `HTTP_FOLDER` at `/app/upload` in the backend
(`docker-compose.yml`) and at `/srv` in Caddy. Another service that reads
uploads mounts the same `${HTTP_FOLDER}`, read-only (for example the optional
Cantaloupe layer: `${HTTP_FOLDER}:/images:ro`).

**Dev setups with `HTTP_FOLDER` other than `./backend/upload`.** Before, the dev
backend wrote into the bind-mounted `backend/upload` source folder whatever
`HTTP_FOLDER` said. Now it writes into `HTTP_FOLDER`. Move the old files once
(dry run first; never overwrites, skips entries already present):

```bash
just migrate_dev_uploads
just migrate_dev_uploads --apply
```

Production (`prod.yml`) already mounted `HTTP_FOLDER` at `/app/upload`:
nothing to move.

Uploaded files and manifests are public: anyone with the URL can read them. `caddy/Caddyfile` sends `X-Content-Type-Options: nosniff` on every file, and `Content-Security-Policy: sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox` on every type except raster images, JSON and PDF: an uploaded HTML, SVG or XML file runs in an opaque origin, with no access to the Caddy host or the page that embeds it.

---

### Content Security Policy (frontend)

The frontend sends a Content Security Policy header, built by `frontend/csp.mjs`:
by `serve` in production (written to `serve.json` when the container starts) and by
the Vite dev server. A change needs a restart of the frontend container, not a rebuild.
The policy derives from `BACKEND_HOST`, `CADDY_HOST`, `ASSISTANT_URL` and `OIDC_ISSUER`.

| Key | Description | Default |
|---|---:|---|
| `CSP_MODE` | `report-only`: the browser only reports violations (console, `CSP_REPORT_URI`) and blocks nothing. `enforce`: violations are blocked. `off`: no header | `report-only` |
| `CSP_FRAME_ANCESTORS` | Sites allowed to embed the frontend in an iframe (`frame-ancestors`), space separated. The public viewer (`/mirador/…`, `/manifest/…`) is meant to be embedded anywhere with the snapshot iframe code, so the default allows every site. Set `'self'` if you don't publish embeds | `*` |
| `CSP_EXTRA_SOURCES` | Extra sources added to `img-src`, `media-src`, `connect-src` and `frame-src`, space separated | (empty) |
| `CSP_SCRIPT_SRC_EXTRA` | Extra script hosts (`script-src`), space separated | (empty) |
| `CSP_REPORT_URI` | Optional URL receiving violation reports (`report-uri`) | (empty) |

What the policy allows and why:

- Scripts: the app itself, plus the hosts players and editors load code from at runtime: `www.youtube.com` (YouTube player API), `unpkg.com` (PeerTube embed API), `cdn.jsdelivr.net` (Monaco editor, hls.js, flv.js) and `cdnjs.cloudflare.com` (dash.js). No `'unsafe-eval'` (not needed). The dev server also allows inline scripts (React Refresh preamble) and websockets (hot reload).
- Images, media, `fetch` and iframes: any `https:` host, because IIIF manifests, images and videos come from any server, and PeerTube videos and IIIF login windows are iframes on any host. `http:` is added when one of the instance's own URLs is plain `http` (local setups).
- Styles: `'unsafe-inline'` (MUI/emotion and Mirador inject styles); styles and fonts from `cdn.jsdelivr.net` (Monaco).
- Workers from `'self'`, `blob:` and `data:` (Monaco); `object-src 'none'`; `base-uri 'self'`.

To switch to `enforce`: run in `report-only` first, use the app (projects, Mirador with external manifests, video, annotation editor, media and manifest editors, assistant) and check the browser console for `Content-Security-Policy` reports. Add what your instance needs with `CSP_EXTRA_SOURCES` / `CSP_SCRIPT_SRC_EXTRA`, then set `CSP_MODE=enforce` and restart the frontend container.

---

### Backups (`backup.sh`)

Not read from `.env`: set them in the cron line or the shell that runs `backup.sh` / `just backup`. Details in [docs/BACKUP.md](docs/BACKUP.md).

| Key | Description | Default / Example |
|---|---:|---|
| `BACKUP_DIR` | Where snapshots are written | `./backups` |
| `BACKUP_KEEP_DAILY` | Number of daily snapshots kept | `7` |
| `BACKUP_KEEP_WEEKLY` | Number of weekly snapshots kept | `4` |
| `BACKUP_UPLOAD_DIR` | Upload folder to save | `HTTP_FOLDER`, else the caddy container's `/srv` mount |
| `BACKUP_EXCLUDE` | Space-separated rsync patterns not saved (regenerable caches) | empty |
| `BACKUP_REMOTE` | rsync/ssh target for an off-site copy, only used when set | empty, e.g. `backup@host:/srv/backups/mmu` |

---

### IIIF Image server (Cantaloupe, optional)

Off by default. Enable it by adding `cantaloupe.yml` and either `cantaloupe-port.yml` (published port) or `cantaloupe-traefik.yml` (Traefik) to `COMPOSE_FILE`. See [`cantaloupe/README.md`](cantaloupe/README.md).

| Key | Description | Default / Example |
|---|---:|---|
| `IIIF_IMAGE_SERVER_URL` | Public base URL of the IIIF Image server, without trailing slash and without `/iiif/3`. Empty: no image server is used. Also used by Cantaloupe for the ids in `info.json`, and by the backend (given to it by `cantaloupe.yml` only) to add an `ImageService3` to the images of the manifests it creates | empty (disabled) / `http://localhost:8182` (dev) / `https://mmu-iiif.your-domain.com` (prod) |
| `CANTALOUPE_PORT` | Published port of Cantaloupe (`cantaloupe-port.yml` only) | `8182` |
| `CANTALOUPE_NAME` | Traefik router name (`cantaloupe-traefik.yml` only) | `mmu-iiif` (prod sample) |
| `CANTALOUPE_HOST` | Public host of Cantaloupe (`cantaloupe-traefik.yml` only) | `mmu-iiif.your-domain.com` (prod sample) |
| `CANTALOUPE_JAVA_OPTS` | JVM options, heap size first | `-Xms128m -Xmx1g` |
| `IIIF_IMAGE_AUTH` | Also given to the backend, only to show it in the admin's read-only settings. `on`: every request to the image server needs an image token, checked by the backend. Anything else: no check. **Does not make files private** (Caddy still serves them) and **breaks image loading in Mirador**, which does not send the token yet: leave it off. See "Access control" in `cantaloupe/README.md` | `off` |
| `IIIF_IMAGE_TOKEN_SECRET` | Secret signing the image tokens the backend gives to logged-in users (`GET /media/image-token`, 15 minutes). Empty: that route answers 404 and every token is refused | empty |
| `IIIF_IMAGE_INTERNAL_SECRET` | Secret Cantaloupe sends to the backend's internal access check (`GET /internal/media-access`). Empty: that route answers 404 | empty |
| `IIIF_IMAGE_AUTH_CACHE_SECONDS` | How long Cantaloupe keeps an access answer per image and token | `60` |

The admin page's read-only settings show which server serves images: "IIIF image server" gives the Cantaloupe URL the backend received, or says images are served by Caddy only; "Image server access control" gives `IIIF_IMAGE_AUTH` (on/off). No secret is shown.

Manifests created in MMU (manifest creation form, assistant proposals) get, for each of MMU's own uploaded images in JPEG, PNG, TIFF, GIF or BMP, an IIIF Image API 3 service `IIIF_IMAGE_SERVER_URL/iiif/3/<hash>~<file>` on the painting body, so Mirador loads tiles instead of the whole file. The body `id` stays the file server URL, for viewers without image service support. WebP files, file names containing `~` and external images get no service. This applies to manifests created after the server is enabled; existing manifests (and their copies in project workspaces and snapshots) get the services from `just manifests-image-services`, see `cantaloupe/README.md`. With `IIIF_IMAGE_SERVER_URL` empty, or without `cantaloupe.yml`, manifests are created as before.

---

### Custom Assets

Place custom UI assets in the `customAssets/` folder (frontend). Typical files:
- `favicon.svg`
- `landing-background.webp`
- `CustomTerms.tsx`
- `Consent.tsx`

---

### Notes & Best practices

- Never commit `.env` to source control. Add `.env` to `.gitignore` if not already ignored.
- Treat `JWT_SECRET`, `JWT_EMAIL_VERIFICATION_TOKEN_SECRET`, `SESSION_SECRET`, `OIDC_CLIENT_SECRET`, `SMTP_PASSWORD`, and `DB_PASS` as secret values and rotate them when needed.
- Use the provided `.env.dev.sample` for local development. Use `.env.prod.sample` as a starting point for production and adapt values for Traefik / your domain.

