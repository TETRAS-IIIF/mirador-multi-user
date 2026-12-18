# Realtime annotation events

MMU broadcasts annotation and assistant-run (batch) changes to connected
clients over socket.io, on the same port as the REST API, and keeps an
append-only log of every event in the `annotation_event` table so that a
client that was disconnected can catch up over REST.

The backend half lives in `backend/src/realtime/`; the events are emitted
from `AnnotationService`, so every writer broadcasts automatically: the MMU
frontend, older clients writing whole pages, and mmu-agents-backend, which
drives the same REST API.

## Connecting

- URL: the backend origin, default socket.io path (`/socket.io`). No global
  prefix, same port as the REST API.
- Auth at handshake, exactly like the REST `AuthGuard`: the login JWT,
  verified for signature, expiry, confirmed email, revocation
  (`TokenVersionService`) and subscription. Pass it as
  `auth: { token }` (socket.io client) or as an `Authorization: Bearer`
  header. No token, an invalid token, or a personal access token
  (`mmu_pat_...`): the connection is refused (`connect_error`).
- The handshake allows the same origins as the REST API (`FRONTEND_URL` +
  `API_CORS_ORIGINS`); requests without an `Origin` header (server-to-server)
  are let through, as on the REST side.

## Subscribing

- `subscribe` with `{ projectId }`: the server checks the read rights on the
  project and joins the room `project:<id>`. The acknowledgement is
  `{ ok: true, projectId, right, lastEventId }`, or `{ ok: false, error }`
  when refused (no join). Rights are re-checked on every subscribe.
  `lastEventId` is the latest event this right may see (`0`: none yet; `null`:
  could not be read): the cursor for a later catch-up, even when no live event
  arrives before a disconnect.
- `unsubscribe` with `{ projectId }`: leaves the room.
- A connection's right on each joined project is remembered and refreshed at
  every re-validation (below); emission filters on it.

## Channels and contract

Two channels: `annotation-event` and `batch-event`. Every event, on the
socket and in catch-up answers, carries **`v: 1`** and the log **`id`**
(the catch-up cursor) plus **`createdAt`**.

**Changes are additive only**: new fields may appear, existing fields keep
their meaning, and consumers must ignore fields they do not know. Several
consumers depend on this contract (frontend, future activity feed, possibly
mmu-agents-backend later).

Annotation event (`annotation-event`):

```json
{
  "v": 1,
  "kind": "annotation",
  "id": 123,
  "createdAt": "2026-12-18T10:00:00.000Z",
  "projectId": 42,
  "annotationPageId": "https://example.org/canvas/1/annotationPage",
  "annotationId": "https://example.org/anno/1",
  "action": "created | updated | deleted | accepted",
  "status": "draft | published",
  "version": "3",
  "origin": "human | ai",
  "batchId": 7,
  "model": "claude-opus-5-5",
  "by": { "id": 10, "name": "alice" }
}
```

- The annotation's content is never in the event: the log is kept, and would
  go on serving text that was deleted since. Read the page again through the
  REST routes instead.
- `status` is the annotation's status at event time (for `deleted`: before the
  delete). An accepted assistant annotation keeps `origin: "ai"`: use `status`,
  not `origin`, to recognize a draft.
- `origin`, `batchId` and `model` let clients tell assistant activity apart
  and group drafts by run. `version` is the annotation's `mmu:version`.

Batch event (`batch-event`), for the assistant runs:

```json
{
  "v": 1,
  "kind": "batch",
  "id": 124,
  "createdAt": "2026-12-18T10:00:00.000Z",
  "projectId": 42,
  "batchId": 7,
  "action": "created | status-changed | accepted | reverted",
  "status": "running | done | cancelled | reverted",
  "counts": { "draft": 2, "published": 1, "editedByHuman": 0 },
  "by": { "id": 10, "name": "alice" }
}
```

- `counts` is present on `accepted` and `reverted` (the totals after the
  operation); omitted on `created` and `status-changed`.
- `DELETE /annotation-batch/:id` is the same operation as
  `POST /annotation-batch/:id/revert` and emits the same `reverted` event.

## Visibility: drafts and runs are writers-only

The socket and the catch-up endpoint apply the same rule, mirroring the REST
read rules:

- an event about a **published** annotation goes to every connection holding
  read rights on the project;
- an event about a **draft** annotation, and every **batch** event, goes only
  to connections holding write rights (editor or admin) on the project.
  Readers must not even learn that drafts or runs exist.

The rule is fixed at event time and stored on the log row (`visibility`),
so catch-up filters the same way as the live socket.

## Catch-up after a disconnect

`GET /realtime/events?projectId=<id>&since=<eventId>` (REST, `AuthGuard` +
read rights on the project):

- returns the log entries after `since` (default `0`), ordered by id,
  serialized exactly like the socket events;
- capped at 500 entries; when more may exist, the answer carries
  `next` (the id of the last returned entry) — pass it as the next `since`;
  `next` is `null` when the log is exhausted;
- readers only get the `all` events, writers also get draft and batch
  events — same filtering as the socket.

Answer shape: `{ "events": [ ... ], "next": 123 | null }`.

Clients call it on reconnect with the last event id they saw.

## Connection re-validation

Access tokens expire and rights can change mid-session, so each connection
is re-validated every `REALTIME_REVALIDATION_SECONDS` (default `300`, i.e.
5 minutes; `0` turns the periodic check off — handshake and subscribe checks
still apply):

- the token is re-verified (signature, expiry, revocation, subscription): on
  failure the connection is disconnected; when the check itself is temporarily
  unavailable, the connection stays and is checked again at the next tick;
- the rights on every joined room are re-checked: a lost read right drops
  the room (the connection stays up), a changed right is refreshed; a
  transient lookup error keeps the room and retries at the next tick.

## Scaling note

The room registry is in memory: fine while the backend runs as a single
process. With several replicas, switch to the socket.io Redis adapter; the
event log lives in MariaDB, so catch-up keeps working across replicas.

## Log retention

The log is append-only: its rows are deleted only with their project. It serves catch-up
now and the activity feed / audit later; a retention job is a separate
decision to make before the table grows large.
