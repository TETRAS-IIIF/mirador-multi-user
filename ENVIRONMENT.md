# Mirador multi user

Available environment variables for Mirador Multi User. These can be set in the `.env` file before launching the application.

We provide suitable dev config in `.env.dev.sample` and production config in `.env.prod.sample`. You can copy the one you need and customize it with your own values. Do NOT commit secrets to the repository.

---

## Quick checklist

- Copy one of the sample files (`.env.dev.sample` or `.env.prod.sample`) to `.env` and edit values.
- Ensure secrets (JWT, DB password, OIDC client secret, SMTP password) are set in `.env` and never committed.
- For production, make sure `JWT_SECRET`, `JWT_EMAIL_VERIFICATION_TOKEN_SECRET`, and `DB_PASS` are set and strong. `just new-instance` generates them; `just check-env` checks them.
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
| `MAX_API_PAYLOAD_SIZE` | Max JSON payload size (in MB) | `50` |
| `SALT` | Bcrypt salt rounds for password hashing | `10` |
| `MAX_UPLOAD_SIZE` | Max file upload size (in MB) | `5` |
| `ALLOW_CREATE_USER` | Enable/disable account creation | `true` |
| `ALLOW_YOUTUBE_MEDIA` | Allow adding YouTube videos as media | `true` |
| `ALLOW_PEERTUBE_MEDIA` | Allow adding PeerTube videos as media | `true` |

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

How revocation works:

- Every user has a `tokenVersion` (database column, `0` at first). Tokens carry it in the `tv` claim; tokens without it (issued before this feature) count as version `0`, so upgrading logs nobody out.
- A password change (profile page or reset link), an email change and the "Log out of all devices" button of the profile page (`POST /auth/logout-all`) raise the version: every token issued before stops working, copied API tokens included. After a password or email change from the profile page, the browser that made the change receives a new token and stays logged in.
- Each authenticated request checks the token's version, and that the user still exists and has a confirmed email. Revocations made by the same backend process apply at once; with several backend processes, within `TOKEN_VERSION_CACHE_SECONDS`.
- The admin flag cannot be changed through the API (it is set in the database). After changing it by hand, raise the user's version too: `UPDATE user SET _isAdmin = …, tokenVersion = tokenVersion + 1 WHERE id = …`.
- Recommendation: since revocation now covers the cases above, `JWT_EXPIRES_IN` can stay at `24h`. A shorter lifetime (e.g. `8h`) narrows the window for a stolen token, but logs users out sooner and ends long assistant runs that started with an older token; there is no refresh token yet.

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

Note: The dev sample has SMTP values empty by default to avoid accidental email sending.

---

### Swagger (API docs)

| Key | Description | Default |
|---|---:|---|
| `SWAGGER_RELATIVE_PATH` | Path where Swagger UI is served | `api` |
| `SWAGGER_TITLE` | Title of the API docs | `Mirador MultiUsers API` |
| `SWAGGER_DESCRIPTION` | Description shown in Swagger | `API Documentation for Mirador MultiUsers (MMU)` |
| `SWAGGER_VERSION` | API version | `0.1` |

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

---

### Authentication modes

You can enable one or both authentication methods.

| Key | Description | Values |
|---|---:|---|
| `OPENID_CONNECTION` | Enable OpenID Connect login | `true`/`false` |
| `CLASSIC_AUTHENTICATION` | Enable classic email/password login | `true`/`false` |

If using OpenID Connect, set these (OIDC values often differ between dev and prod):

| Key | Description |
|---|---:|
| `OIDC_ISSUER` | URL of your OIDC identity provider |
| `OIDC_CLIENT_ID` | OIDC client ID |
| `OIDC_CLIENT_SECRET` | OIDC client secret (secret — do NOT commit) |
| `OIDC_REDIRECT_URI` | Redirect URI for the OIDC callback |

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
- Turning the check on does not affect tokens issued before (they expire within 24 h); turning it off lifts it at once.

---

### Database

| Key | Description | Default / Example |
|---|---:|---|
| `DB_USER` | Database username | `mirador` |
| `DB_PASS` | Database password | REQUIRED (set in `.env`; do NOT commit) |
| `DB_DATABASE` | Database name | `multiUsers` |
| `DB_HOST` | Hostname of the database container | `db` |
| `DB_EXPOSE_PORT` | Exposed DB port (for DBeaver, etc.) | `3306` |
| `DB_MIGRATIONS_RUN` | Apply pending migrations when the backend starts | `true` |

---

### Caddy (static file server used for uploads)

| Key | Description | Default / Example |
|---|---:|---|
| `HTTP_FOLDER` | Path to public files served by Caddy | `./backend/upload` (dev), `./upload` (prod sample) |
| `LOG_FOLDER` | Path to Caddy logs | `./logs` |
| `CORS_ALLOWED_HOSTS` | Whitelisted origins for static file access | `*` (accept all) |
| `CADDY_HTTP_PROTOCOL` | HTTP or HTTPS for Caddy | `http` (dev) / `https` (prod) |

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

