# HTTP API (v1)

Base URL comes from config (`EUCLID_API_URL`). JSON everywhere. Errors use one shape:
```json
{ "error": { "code": "unknown_collection", "message": "Collection 'foo' is not declared in euclid.json" } }
```

## Authentication
| Caller | Credential | Header |
|---|---|---|
| Web shell | Session cookie (HttpOnly, from Google sign-in) | `Cookie` |
| iOS hub | Session token | `Authorization: Bearer <session token>` |
| CLI | Personal access token (`eu_pat_…`) | `Authorization: Bearer eu_pat_…` |
| MCP clients | OAuth 2.1 access token (see `cli-mcp.md`) | `Authorization: Bearer …` |
| Mini apps (SDK) | App token from `/launch` | `Authorization: Bearer <app jwt>` |

App tokens are accepted **only** on `/v1/data/*` and `/v1/errors`. Account-level credentials are **rejected**
on `/v1/data/*`. Data access always goes through an app token.

CORS: `/v1/data/*` and `/v1/errors` allow any origin, including `null` (web sandboxed iframes) and
`euclid://<appId>` (iOS), and never use cookies. Everything else
allows only the shell origins in config.

## Account
| Method & path | Body → Response |
|---|---|
| `GET /v1/auth/google` | Starts Google sign-in (`?surface=web\|ios\|cli`) |
| `GET /v1/auth/google/callback` | Creates the session; web: sets the cookie and redirects to the shell; iOS: redirects to `euclid-auth://callback#token=…`; CLI: shows a one-time code |
| `POST /v1/auth/logout` | → `204`, revokes the session |
| `GET /v1/auth/methods` | → `{ dev, google }`: which sign-in options this server offers |
| `GET /v1/me` | → `{ id, email, displayName }` |
| `POST /v1/tokens` | `{ label }` → `{ token }` (CLI PAT; shown once) |
| `DELETE /v1/me` | → `204` (M4; cascades everything the account owns) |

## Apps
| Method & path | Body → Response |
|---|---|
| `GET /v1/apps` | → `{ owned: App[], shared: App[] }`. `App` includes `iconDesign` (the icon maker's design, ADR-030, or null), `hasCard` (the live version has a library card, ADR-029), `liveNote` (`{ message, since }`: the live version's message, when it isn't the first version and has one; for What's new), `ownerName` (the owning person's name, or null for an org; "From Alex"), `liveDeploymentNumber` and, for admins, `pendingDeployment`: the newest never-live version that's newer than every version that was ever live (so rolled-back versions aren't offered again) |
| `POST /v1/apps` | `{ name, slug?, icon?, color?, orgId? }` → `App` |
| `GET /v1/template` | → `{ files }`: the template a new app starts from (`templates/react`'s source) plus its `CLAUDE.md`, for the web's "Download the template" |
| `GET /v1/apps/:appId` | → `App & { liveDeployment?, role }` |
| `PATCH /v1/apps/:appId` | `{ name?, icon?, color?, iconDesign? }` → `App` (admin+). `iconDesign` is an `IconDesign` (`packages/contracts/src/icon.ts`) or null to go back to icon + color |
| `DELETE /v1/apps/:appId` | → `204` (owner) |
| `POST /v1/apps/:appId/launch` | `{ deploymentId? }` → `{ deployment: { id, number }, env, role, bundle: { baseUrl, files }, appToken, appTokenExpiresAt }`. `409` if the version isn't `ready` |
| `POST /v1/apps/:appId/dev-token` | `{ manifest }` → `{ env: "preview", appToken, appTokenExpiresAt }`. Live preview (ADR-024): access rules from this manifest, preview data only, admins only. Call again to refresh or after euclid.json changes |
| `POST /v1/apps/:appId/token` | `{ deploymentId? }` → `{ env, deployment, appToken, appTokenExpiresAt }`. Refreshes a running app's token. Prod tokens always bind to the **current** live deployment (its manifest decides access rules); a specific deployment means preview and needs admin |
| `DELETE /v1/apps/:appId/data?env=preview` | → `204` (admin+; `env=prod` requires `confirm: app slug` in body) |
| `GET /v1/apps/:appId/export` | → JSON download (admin+): `{ exportedAt, app, liveVersion: { number, source }, data: { collection: Doc[] } }`, prod documents only |

`launch` without `deploymentId` uses the live deployment and `env=prod`. With `deploymentId`, it needs admin+
and gives `env=preview`.

## Deployments
| Method & path | Body → Response |
|---|---|
| `POST /v1/apps/:appId/deployments` | `{ baseDeploymentId?, files: Record<path, string \| null>, message?, force? }` → `Deployment` (`source_only`). `400` with `details` if the merged source is invalid. `409` with `error.latest` if `baseDeploymentId` isn't the newest version (ADR-019), unless `force` |
| `PUT /v1/deployments/:id/bundle/files/<path>` | Raw file bytes → `{ path, sha256, size }`. One request per bundle file (keeps each request within the free plan's CPU limit). Admin+, only while `source_only` |
| `POST /v1/deployments/:id/bundle/complete` | `{ files: FileEntry[] }` (files.json) → `Deployment` (`ready`). Every entry must match an uploaded file's sha256 and size; the server sets content types |
| `POST /v1/deployments/:id/bundle/fail` | `{ buildLog }` → `204`, status `failed` |
| `GET /v1/apps/:appId/deployments` | → `Deployment[]` (newest first), each with `live` and `wasLive` |
| `GET /v1/deployments/:id` | → `Deployment & { buildLog, files }` (admin+) |
| `GET /v1/deployments/:id/source` | → `{ files: Record<path, string> }` |
| `POST /v1/apps/:appId/promote` | `{ deploymentId }` → `App` (admin+, deployment must be `ready`) |

Limits: 2 MB of source per deployment, text files only, paths relative with no `..`. Bundles: `index.html` plus `assets/*` with allowed types, 5 MB per file, 10 MB and 100 files total. Rules live in `packages/contracts`.

## Data (app token only; app and env come from the token)
| Method & path | Body → Response |
|---|---|
| `POST /v1/data/:collection` | `data` → `Doc` |
| `GET /v1/data/:collection/:id` | → `Doc` |
| `PUT /v1/data/:collection/:id` | `data` → `Doc` (create-or-replace; id must match `^[A-Za-z0-9_-]{1,64}$`; replacing an existing doc follows the update rules for the mode) |
| `PATCH /v1/data/:collection/:id` | partial `data` → `Doc` |
| `DELETE /v1/data/:collection/:id` | → `204` |
| `POST /v1/data/:collection/query` | `{ where?, orderBy?, limit?, cursor? }` → `{ items, nextCursor? }` |

## Data viewer (owners and admins; account auth)
| Method & path | Body → Response |
|---|---|
| `GET /v1/apps/:appId/data?env=prod\|preview` | → `{ env, collections: [{ name, count, lastUpdated }] }` |
| `GET /v1/apps/:appId/data/:collection?env=&cursor=` | → `{ items: [Doc + ownerEmail], nextCursor? }` (50 per page, newest change first) |
| `PUT /v1/apps/:appId/data/:collection/:id?env=preview` | `data` → `Doc` (test data only; live data is read-only here) |
| `DELETE /v1/apps/:appId/data/:collection/:id?env=preview` | → `204` |
| `DELETE /v1/apps/:appId/data?env=preview` | → `{ deleted }` ("Reset test data") |

## Live preview on the phone (ADR-024)
| Method & path | Body → Response |
|---|---|
| `PUT /v1/apps/:appId/dev-build` | admin+ `{ manifest, files: [{ path, base64 }] }` (≤ 8 MB, needs `index.html`) → `{ build, updatedAt }`; replaces this person's preview build and dev manifest, `build` counts up |
| `GET /v1/apps/:appId/dev-build/status` | admin+ → `{ build, updatedAt }` (`?token=1` adds a fresh preview `appToken`); polled by the hub every 1.5 s while a preview is open |
| `GET /v1/apps/:appId/dev-build` | admin+ → `{ build, files: [{ path, contentType, sha256, base64 }], csp, capabilities, role, env: "preview", appToken, appTokenExpiresAt }` |
| `DELETE /v1/apps/:appId/dev-build` | → `204` |

| `POST /v1/apps/:appId/dev-build/console` | admin+ `{ lines: [{ level, text, at }] }` (≤ 100) → `{ seq }`; the last 200 lines are kept |
| `GET /v1/apps/:appId/dev-build/console?after=N` | admin+ → `{ seq, lines: [{ seq, level, text, at }] }` |
| `GET /v1/apps/:appId/errors` | admin+ → `{ errors: [{ message, count, people, firstSeen, lastSeen, versions, surface, stack }] }` (last 30 days, grouped by message) |

Apps carry `devBuild: { build, updatedAt } | null` for admins.

## Integrations (ADR-025)
| Method & path | Body → Response |
|---|---|
| `ANY /v1/services/:name/*path` | app token. Forwarded to the app's declared service URL + path + query, with the owner's key added. Returns the service's status, body and content type. `404` undeclared, `409 missing_key`, `413` over 1 MB, `429`, `502 service_unreachable` |
| `POST /v1/exports/:appId/:collection/query` | app token. Query another app's exported collection (see ADR-025 for when it's allowed) → `{ items, nextCursor? }` |
| `GET /v1/apps/:appId/secrets` | admin+ → `{ keys: [{ service, updatedAt }] }` (never values) |
| `PUT /v1/apps/:appId/secrets/:service` | admin+ `{ value }` → `204` |
| `DELETE /v1/apps/:appId/secrets/:service` | admin+ → `204` |
| `GET /v1/apps/:appId/grants` | admin+ → `{ grants: [{ appId, name, icon, color, createdAt }] }` |
| `POST /v1/apps/:appId/grants` | admin+ `{ appId }` → `201` (that app may read this app's exports) |
| `DELETE /v1/apps/:appId/grants/:consumerId` | admin+ → `204` |

Apps carry `capabilities: { connects, services, reads, device }` from their live euclid.json; launch also returns
`csp` and `capabilities` for that version.

## Library cards (ADR-029; account auth)
| Method & path | Body → Response |
|---|---|
| `GET /v1/cards?date=yyyy-MM-dd` | → `{ cards: [{ appId, deploymentId, data }] }` for every app you're in whose live version has a card. `data` holds the results of the manifest's `card.data` queries, read as you with the normal access rules from production: an id query gives a document or null, others up to 20 documents. `{date}` in a query is the date you send (your local date); `{me}` is your account id |
| `POST /v1/card-data` | (app token) `{ date }` → `{ declared, data }`: the card's data in the token's env with the token's euclid.json. The editors' Card panel uses it with a live-preview token, so cards are tried against test data as they're written |
| `GET /v1/cards/:deploymentId/card.html` | → the card's self-contained page (members only). Immutable; cache it by deployment id |

## Members, for apps (app token)
`GET /v1/members` → `{ members: [{ id, name, role, isYou }] }`: everyone in the token's app. `name` is the display
name, or the part of the email before the @; emails aren't returned. SDK: `euclid.members()`, `useMembers()`.

## Errors (app token)
`POST /v1/errors` with `{ message, stack?, context? }` → `202`. Rate limit (30/min per app per user) is planned, not yet enforced.

## Members & invites (built 2026-12-24)
| Method & path | Body → Response |
|---|---|
| `GET /v1/apps/:appId/members` | admin+ → `{ members: [{ accountId, email, displayName, role, addedAt }] }` |
| `POST /v1/apps/:appId/members` | admin+ `{ email, role: 'admin'|'member' }` → `{ members }`; `404` if there's no account (send an invite), `409` if already in |
| `PATCH /v1/apps/:appId/members/:accountId` | admin+ `{ role }` → `{ members }` (the owner's role can't change) |
| `DELETE /v1/apps/:appId/members/:accountId` | admin+, or yourself to leave → `204` (the owner can't be removed) |
| `POST /v1/apps/:appId/invites` | admin+ `{ role, expiresInDays? (1–30, default 7), maxUses? }` → `{ id, role, expiresAt, maxUses, url }` (`url` = `<origin>/invite/<token>`, shown once; only its hash is stored) |
| `GET /v1/apps/:appId/invites` | admin+ → `{ invites }` (usable ones) |
| `DELETE /v1/apps/:appId/invites/:inviteId` | admin+ → `204` |
| `GET /v1/invites/:token` | signed in → `{ app, invitedBy, role, usable, reason, alreadyIn }` |
| `POST /v1/invites/:token/accept` | signed in → `{ appId, role, alreadyIn }` (never lowers an existing role) |

The web shell's `/invite/<token>` page and the hub's `euclid://invite/<token>` both accept invites.

## Requests (account auth; built 2026-12-25)
Anyone in an app can ask its makers for a change. Everyone in the app sees an app's requests; owners and admins set
`done` or `dismissed`, and authors can withdraw (dismiss) their own. Claude uses them through `list_requests` and
`resolve_request` (docs/cli-mcp.md).

| Endpoint | Notes |
|---|---|
| `GET /v1/apps/:appId/requests?status=` | → `{ requests: Request[] }`, newest first. `Request` is `{ id, appId, appName, text, status, author: { id, name, isYou }, createdAt, updatedAt }` |
| `POST /v1/apps/:appId/requests` | `{ text }` (1–500 characters) → `Request` (any member; at most 100 open per app) |
| `PATCH /v1/apps/:appId/requests/:id` | `{ status: "open" \| "done" \| "dismissed" }` → `Request` (admin+, or the author dismissing their own) |
| `GET /v1/requests?status=open` | → `{ requests }` across every app you're in (the web's Home and Requests pages) |

## App backends (app token; ADR-031, built 2026-12-25)
| Endpoint | Notes |
|---|---|
| `ANY /v1/server/:appId/*path` | Runs the token's version's `server/index.js` with the request (path after the app id, query, body up to 1 MB). The backend gets `x-euclid-kind: request` and `x-euclid-user: { id, name, role }` from the token; callers' `Authorization`, cookies and `x-euclid-*` headers are dropped. The backend's own `fetch` reaches hosts in `connects`, and declared `services` URLs with the owner's key added (`409 missing_key` until it's set). Returns the backend's response. `404 no_server` if the version has none, `409 no_server` for live-preview tokens, `502 server_failed` if it throws past its limits (50 ms CPU, 20 subrequests). `server/` files are never served from `/b/…` |

## Live data (app token; ADR-032, built 2026-12-25)
`GET /v1/live` with `Upgrade: websocket` and `Sec-WebSocket-Protocol: euclid, <app token>` (browsers can't set headers
on WebSockets). Answers `101` with protocol `euclid`, then sends `{"type":"change","collection":"<name>"}` whenever
anything writes to that collection in the token's app and env (the data API, the app's server, the data viewer), or
`"*"` when test data is reset. Never document contents: refetch through the data API. Send `ping` to get `pong`
(keepalive). The connection closes (`4001`) once its token has expired. `401` without a valid token, `426` without
an upgrade.

## Connections (account auth; ADR-033, built 2026-12-25)
People you know on Lineform, formed when someone joins an app according to its `"sharing"` mode (`together`: with
everyone in it; `pairs`: with whoever shared it; `solo`: the app can't be shared with members). Names only, never emails.

| Endpoint | Notes |
|---|---|
| `GET /v1/connections` | → `{ connections: [{ id, name, since, via, apps: [{ id, name, icon, color }] }] }`, newest first. `via` is the app the connection formed in; `apps` are the apps you both use |
| `DELETE /v1/connections/:id` | → `204`. Removes it for both people; nobody leaves an app, and sharing another app later won't reconnect you automatically |
| `POST /v1/apps/:appId/members` | also accepts `{ accountId, role }` for one of your connections (instead of `email`); `403` for `solo` apps. Members (not just admins) may add people as members, and make invite links (`POST /v1/apps/:appId/invites`, role `member`), when the app's `sharing.invite` is `"everyone"`, the default |
| `GET /v1/apps/:appId/people` | any member → `{ people: [{ id, name, role, isYou, connection }], canInvite }`. `connection` is how you stand with each: `you`, `connected`, `requested` (you asked), `incoming` (they asked), `none` |
| `GET /v1/connections/requests` | → `{ incoming: [{ id, name, app, at }], outgoing: [...] }`. `id` is the other person |
| `POST /v1/connections/requests` | `{ to, appId }`: ask someone you share that app with (`404` otherwise) → `{ status: "requested" }`, or `"connected"` if they'd already asked you |
| `POST /v1/connections/requests/:from/accept` | → `{ status: "connected" }`. Accepting overrides an earlier removal |
| `DELETE /v1/connections/requests/:other` | decline one to you, or cancel one you sent → `204` |

`GET /v1/members` (app token) now also returns `connection` for each member, from the point of view of the person
using the app.

## Spaces (ADR-033, built 2026-12-25)
For apps with `"sharing": "spaces"`: separate groups in one app, each with its own people and data. Everyone in the
app has at least one space; a personal one ("Robin's") is made the first time they open it.

- `POST /v1/apps/:appId/launch` and `POST /v1/apps/:appId/token` take an optional `spaceId` (must be one of yours,
  else `404`). Without it: the space opened last. The response adds `space: { id, name }`, `role` is your role in the
  space, and the app token carries the space: data, members, live updates and the app's server are all scoped to it.
- Members, people and invites take an optional `spaceId` (default: your current space): `POST /v1/apps/:appId/members`
  adds someone to the space (and to the app as a member), `GET /v1/apps/:appId/people?space=` lists a space, and
  `POST /v1/apps/:appId/invites` makes a link into the space. `ownSpace: true` instead makes a link to the app alone:
  the person gets their own space and doesn't see yours. Inviting needs space owner/admin, or `sharing.invite`
  `"everyone"`.

| Endpoint | Notes |
|---|---|
| `GET /v1/apps/:appId/spaces` | → `{ spaces: [{ id, name, role, people }] }`, most recently opened first |
| `POST /v1/apps/:appId/spaces` | `{ name }` → `201` the new space, with you as owner. `403` in apps without spaces |
| `PATCH /v1/apps/:appId/spaces/:spaceId` | `{ name }`: rename (space owner or admin) |
| `DELETE /v1/apps/:appId/spaces/:spaceId/members/:accountId` | leave (`me`) or remove someone (space owner/admin). The last person out deletes the space and its data; an owner leaving hands ownership to the longest-standing person |
| `GET /v1/spaces` (app token) | the SDK's `euclid.spaces.list()`: as above, plus `current` |
| `POST /v1/spaces` (app token) | `{ name }`: `euclid.spaces.create()` |

Apps with spaces can't `exports` collections (other apps read without a space).

## Invite choices, codes and asking to join (ADR-033, built 2026-12-25)
`POST /v1/apps/:appId/invites` also takes:
- `connect: "everyone" | "sharer"`: what joining does to connections, only when the app has `"choose": ["sharer"]`
  (`400` otherwise). `GET /v1/apps/:appId/people` says `sharerChooses`.
- `code: true`: the response adds `code` (`ABCD-2345`, 8 characters without 0/O/1/I/L), stored hashed like the link.
- `needsApproval: true`: accepting makes a request instead of joining.

| Endpoint | Notes |
|---|---|
| `GET /v1/invites/:token`, `GET /v1/invites/code/:code` | the invite page: adds `space?`, `needsApproval`, and `connectChoices: [{ id, name }]` (people the joiner may choose to connect with, when the app has `"choose": ["joiner"]`; else `null`). Codes ignore case and the dash |
| `POST /v1/invites/:token/accept`, `POST /v1/invites/code/:code/accept` | optional `{ connectWith: [ids] }` from `connectChoices`. `201` joined; `200` already in; `202 { appId, pending: true, requestId }` when the invite needs approval |
| `GET /v1/apps/:appId/join-requests?space=` | app owners/admins (or the space's owners/admins) → `{ requests: [{ id, person: { id, name }, spaceId, at }] }` |
| `POST /v1/apps/:appId/join-requests/:id` | `{ approve: boolean }`. Approving joins them, with the invite's role, space and connection choices |
| `GET /v1/join-requests` | every request you can answer, across apps: `{ requests: [{ id, appId, app, space, name, at }] }` (the People pages) |

## Circles: connections per app (ADR-033, built 2026-12-25)
In apps with `"sharing": "circles"` (or `"see": "connections"`), a `shared` collection returns only the caller's
documents and those of people they're connected with **in that app** (`app_connections`). Being connected on
Lineform alone doesn't count, so connecting in one app never opens up another. Connections in an app form on joining
(by the app's mode), by accepting a request made in it, or by the app's server (`ctx.people.connect`).

- Member `connection` statuses (`GET /v1/members`, `GET /v1/apps/:appId/people`) are per app.
- `POST /v1/connections/requests` connects you straight away only if you're already connected in that app.
- `DELETE /v1/connections/:id/apps/:appId` → `204`: stop being connected in one app (the Lineform connection stays).
  `DELETE /v1/connections/:id` removes the connection everywhere, including every app.
- `GET /v1/members/requests` (app token) → `{ incoming: [{ id, name, at }], outgoing }`: requests made in this app.
- Joins, leaves and connections send `"*"` on the app's live channel, so open apps refetch their data and members.

## Ideas (account auth; built 2026-12-25)
Your own scratch list of apps and changes you might make, shown on the web's Home. Private to the signed-in account
and not tied to an app.

| Endpoint | Notes |
|---|---|
| `GET /v1/ideas` | → `{ ideas: Idea[] }`, newest first. `Idea` is `{ id, text, createdAt }` |
| `POST /v1/ideas` | `{ text }` (1–1000 characters) → `Idea` (at most 500 per person) |
| `DELETE /v1/ideas/:id` | → `204`; `404` if it isn't yours |

## Bundles
`GET /b/:sig/:deploymentId/*path` serves built files from KV. `sig` is an HMAC over
`deploymentId + accountId + expiry` and is valid for 1 hour. Responses carry the CSP from `security.md`.

## Error codes
`unauthorized` 401 · `forbidden` 403 · `not_found` 404 · `invalid_request` 400 · `unknown_collection` 400 ·
`doc_too_large` 413 · `quota_exceeded` 429 · `rate_limited` 429 · `build_failed` 422 · `conflict` 409 · `no_server` 404/409 ·
`server_failed` 502.
