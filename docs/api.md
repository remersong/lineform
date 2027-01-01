# HTTP API (v1)

Base URL comes from config (`LINEFORM_API_URL`). JSON everywhere. Errors use one shape:
```json
{ "error": { "code": "unknown_collection", "message": "Collection 'foo' is not declared in lineform.json" } }
```

## Authentication
| Caller | Credential | Header |
|---|---|---|
| Web shell | Session cookie (HttpOnly, from Google sign-in) | `Cookie` |
| iOS hub | Session token | `Authorization: Bearer <session token>` |
| CLI | Personal access token (`lf_pat_…`) | `Authorization: Bearer lf_pat_…` |
| MCP clients | OAuth 2.1 access token (see `cli-mcp.md`) | `Authorization: Bearer …` |
| Mini apps (SDK) | App token from `/launch` | `Authorization: Bearer <app jwt>` |

A guest (ADR-047) has an app token with the role `guest`, and gets it with their link and key (Guests, below).

App tokens are accepted **only** on `/v1/data/*` and `/v1/errors`. Account-level credentials are **rejected**
on `/v1/data/*`. Data access always goes through an app token.

CORS: `/v1/data/*` and `/v1/errors` allow any origin, including `null` (web sandboxed iframes) and
`lineform://<appId>` (iOS), and never use cookies. Everything else
allows only the shell origins in config.

## Account
| Method & path | Body → Response |
|---|---|
| `GET /v1/auth/google` | Starts Google sign-in (`?surface=web\|ios\|cli`) |
| `GET /v1/auth/google/callback` | Creates the session; web: sets the cookie and redirects to the shell; iOS: redirects to `lineform-auth://callback#token=…`; CLI: shows a one-time code |
| `POST /v1/auth/apple` | iPhone app: `{ identityToken, nonce, name? }` → `{ accountId, token, expiresAt }`. `nonce` is the original; Apple's token holds its SHA-256. `401` if the token isn't Apple's or isn't for our app |
| `POST /v1/auth/review-login` | `{ username, password }` → the same. App Review's one account (ADR-048). `404` unless `REVIEW_PASSWORD` is set, `429` over 10 tries a minute |
| `POST /v1/auth/logout` | → `204`, revokes the session |
| `POST /v1/auth/link` | Signing in a helper on another computer (ADR-049). `{ label }` → `{ code, secret, url, expiresAt }`. The person opens `url` (`/connect/<code>`), within 15 minutes |
| `GET /v1/auth/link/:code` | Account auth. → `{ label }`, what's asking. `404` once it's answered or old |
| `POST /v1/auth/link/:code/answer` | Session only, not an access token. `{ allow }` |
| `POST /v1/auth/link/token` | `{ secret }` → `{ status: "waiting" }`, or once, `{ status: "ready", token }` with an access token. `403` if they said no, `404` if it's old or used |
| `GET /v1/auth/methods` | → `{ dev, google, apple, review }`: which sign-in options this server offers |
| `GET /v1/me` | → `Me`: `{ id, email, displayName, about, picture, showApps, friendRequests, ageGroup }`. `ageGroup` is the highest age rating they may open (13, 16 or 18), or null: ask when they were born. `picture` is an address or null. `showApps` is null until the person has chosen |
| `PATCH /v1/me` | any of `{ displayName, about, showApps, friendRequests }` → `Me`. Name up to 80 characters, `about` up to 160 or null |
| `POST /v1/me/age` | `{ born: "1990-05" }` → `{ open: true, ageGroup }`, or `{ open: false }` for someone under 13, whose account is then closed. Answered once: `409` after that. Not with a CLI token (ADR-052) |
| `PUT /v1/me/picture` | the image itself as the body: JPEG, PNG or WebP, up to 200 KB (shells send a 320 px square) → `Me`. `DELETE` removes it |
| `GET /v1/pictures/:key` | no sign-in: the image. The key is random and changes with every new picture |
| `POST /v1/tokens` | `{ label }` → `{ token }` (CLI PAT; shown once) |
| `DELETE /v1/me` | `{ email }`, your own, to confirm → `204`. Not with a CLI token. Deletes the account for good: your apps for everyone in them, your profile, friends and sign-ins, and what you added in other apps, with anything on it. Groups you owned pass to someone else in them. Offer `GET /v1/apps/:appId/export` for each app first |

## Apps
| Method & path | Body → Response |
|---|---|
| `GET /v1/apps` | → `{ owned: App[], shared: App[] }`. `App` includes `iconDesign` (the icon maker's design, ADR-030, or null), `hasCard` (the live version has a library card, ADR-029), `liveNote` (`{ message, since }`: the live version's message, when it isn't the first version and has one; for What's new), `ownerName` (the owning person's name, or null for an org; "From Alex"), `liveDeploymentNumber` and, for admins, `pendingDeployment`: the newest never-live version that's newer than every version that was ever live (so rolled-back versions aren't offered again) |
| `POST /v1/apps` | `{ name, slug?, icon?, color?, orgId? }` → `App` |
| `GET /v1/template` | No sign-in. → `{ files }`: the template a new app starts from (`templates/react`'s source) plus the guides AI tools read: `AGENTS.md` and `CLAUDE.md` (the same text) and `EXAMPLES.md`. For the helper and "Download the folder" on `/start` |
| `GET /start.md`, `GET /lineform.mjs` | No sign-in. Setup steps for an AI coding tool, and the helper it downloads (`cli-mcp.md`), with this site's address in them |
| `GET /films/:file` | No sign-in. The recordings on the landing page and `/demo`. Answers `Range` requests, which Safari needs to play a video |
| `GET /v1/apps/:appId` | → `App & { liveDeployment?, role }` |
| `PATCH /v1/apps/:appId` | `{ name?, icon?, color?, iconDesign?, onProfiles?, contains? }` → `App` (admin+). `contains`: what's in it, like in lineform.json; both count (ADR-054). `onProfiles: false` keeps the app off everyone's profile. `iconDesign` is an `IconDesign` (`packages/contracts/src/icon.ts`) or null to go back to icon + color |
| `DELETE /v1/apps/:appId` | → `204` (owner) |
| `POST /v1/apps/:appId/launch` | `{ deploymentId? }` → `{ deployment: { id, number }, env, role, bundle: { baseUrl, files }, permissions, user: { id, displayName, picture }, appToken, appTokenExpiresAt }`. `user` is who the app may be told is using it. If `permissions.profile` is null, ask before starting the app, save the answer, and launch again. `403` if Lineform took it down, `403 age_needed` or `too_young` because of its age rating. `409` if the version isn't `ready` `409 privacy_changed` when the live version shows more than the one they agreed to (below) |
| `GET`, `PATCH /v1/apps/:appId/permissions` | What you let this app have (ADR-046): `{ profile, location, reminders }`, each true, false or null (not asked yet). `profile` is your name and picture, always true for the app's owner. PATCH takes any of them as booleans |
| `POST /v1/apps/:appId/dev-token` | `{ manifest, server? }` → `{ env: "preview", appToken, appTokenExpiresAt }`. Live preview (ADR-024): access rules from this manifest, preview data only, admins only. Call again to refresh or after lineform.json changes. `server`: the preview's built server code, null for none, left out to keep what it had |
| `POST /v1/apps/:appId/token` | `{ deploymentId? }` → `{ env, deployment, appToken, appTokenExpiresAt }`. Refreshes a running app's token. Prod tokens always bind to the **current** live deployment (its manifest decides access rules); a specific deployment means preview and needs admin |
| `DELETE /v1/apps/:appId/data?env=preview` | → `204` (admin+; `env=prod` requires `confirm: app slug` in body) |
| `GET /v1/apps/:appId/export` | → JSON download (admin+): `{ exportedAt, app, liveVersion: { number, source }, newestVersion?, data: { collection: Doc[] } }`, prod documents only, and only what you can see in the app; `hidden: { collection: count }` counts the rest. `newestVersion` (same shape) is there when the newest version isn't the live one |

`launch` without `deploymentId` uses the live deployment and `env=prod`. With `deploymentId`, it needs admin+
and gives `env=preview`.

### Privacy (ADR-053)
Apps, invites and invitations carry `privacy: { sealed, lines }`: who can see what people add, in words. `sealed`: nobody but you, whatever the app does.

| Endpoint | |
|---|---|
| `POST /v1/apps/:appId/agree` | `{ deploymentId }` → `204`. The answer to `409 privacy_changed` from launch or token, whose `error` has `details` (what changes, in words) and `deploymentId`. `409` if there's an even newer version. The owner is never asked |
| `GET /v1/apps/:appId/my-data` | any member → JSON download of what you added |
| `GET /v1/apps/:appId/activity` | any member → `{ activity: [{ id, kind, detail, at, by }] }`: what the people who run it did, newest first. `kind`: `live`, `admin`, `not_admin`, `removed`, `download`, `secret` |
| `POST /v1/apps/:appId/copy-links` | admin+ `{ expiresInDays? }` (1–365, default 30) → `{ id, url, expiresAt }`. `url` is shown once. At most 20 at a time |
| `GET /v1/apps/:appId/copy-links`, `DELETE …/:id` | admin+ → `{ links: [{ id, createdAt, expiresAt }] }`, `204` |
| `GET /v1/copies/:token` | signed in → `{ app, from, ageRating, contains, raised, blocked, privacy, needsKeys }`. `privacy` is lines of text |
| `POST /v1/copies/:token` | → `App`: your own copy, without any data. Whoever made the link isn't told |
| `POST /v1/apps/:appId/copy-update` | the copy's owner `{ deploymentId }` → `App`. Takes the maker's newer version, which the app's `copy.update: { deploymentId, message, changes }` offers |

### Age ratings (ADR-052)
Apps (`GET /v1/apps`, `/v1/apps/:appId`) and invites carry `{ ageRating, contains, raised, blocked }`. `ageRating` is 13, 16, 18, or null when the maker hasn't
said what's in it. `contains` is why, in words. Admins also get `content: { code, here }`: what the live version and the app's page each say, null if they don't. `raised`: a moderator set it above what the maker said. `blocked` is what keeps this person out: `age_needed`, `too_young` or null. Opening, refreshing a
token, joining and accepting an invitation answer `403` with the same code. Cards of blocked apps are left out. Incoming invitations have `ageRating`.
Guest links don't work for 16+ and 18+ apps. Live previews aren't checked: they're for the app's own admins, with test data.

## Deployments
| Method & path | Body → Response |
|---|---|
| `POST /v1/apps/:appId/deployments` | `{ baseDeploymentId?, files: Record<path, string \| null>, message?, force? }` → `Deployment` (`source_only`). `400` with `details` if the merged source is invalid. `409` with `error.latest` if `baseDeploymentId` isn't the newest version (ADR-019), unless `force`. Until an app is first live, a Lucide `icon` in its `lineform.json` (other than the template's) becomes its tile if it has no design |
| `PUT /v1/deployments/:id/bundle/files/<path>` | Raw file bytes → `{ path, sha256, size }`. One request per bundle file (keeps each request within the free plan's CPU limit). Admin+, only while `source_only` |
| `POST /v1/deployments/:id/bundle/complete` | `{ files: FileEntry[], warnings?: string[], lock?: string }` (files.json) → `Deployment` (`ready`). `warnings`: what the build noticed, kept as its `buildLog`. Every entry must match an uploaded file's sha256 and size; the server sets content types. `lock`: the `lineform.lock.json` it was built with (ADR-042), added to the version's source if that didn't have it |
| `POST /v1/deployments/:id/bundle/fail` | `{ buildLog }` → `204`, status `failed` |
| `GET /v1/apps/:appId/deployments` | → `Deployment[]` (newest first), each with `live` and `wasLive` |
| `GET /v1/deployments/:id` | → `Deployment & { buildLog, files }` (admin+) |
| `GET /v1/deployments/:id/source` | → `{ files: Record<path, string> }` |
| `POST /v1/apps/:appId/promote` | `{ deploymentId }` → `App` (admin+, deployment must be `ready`) |

Limits: 2 MB of source per deployment, text files only, paths relative with no `..`. Bundles: `index.html` plus `assets/*` with allowed types (code, styles, pictures, fonts, `.wasm`, sound and video, and `.bin` for the rest), 5 MB per file, 10 MB and 100 files total. Rules live in `packages/contracts`.

## Data (app token only; app and env come from the token)
| Method & path | Body → Response |
|---|---|
| `POST /v1/data/:collection` | `data` → `Doc` |
| `GET /v1/data/:collection/:id` | → `Doc` |
| `PUT /v1/data/:collection/:id` | `data` → `Doc` (create-or-replace; id must match `^[A-Za-z0-9_-]{1,64}$`; replacing an existing doc follows the update rules for the mode) |
| `PATCH /v1/data/:collection/:id` | partial `data` → `Doc` |
| `DELETE /v1/data/:collection/:id` | → `204` |
| (all writes) | `data` may also carry `_on: "<item id>"` ("on" collections, when creating) and `_to: ["<account id>"]` ("sent" collections). A `Doc` then has `on` or `to`. `404` if you can't see the item it's on, `403` if you can't send to someone (ADR-034) |
| (`PUT`, `PATCH`) | `_ifUnchanged: "<updatedAt>"`: `409 changed` unless the item is still as you read it. `_ifMissing: true` (`PUT`): `409 exists` if the id is taken (ADR-045) |
| (`PATCH`) | `{ _add: { field: amount } }`, alone: adds to number fields; a missing one starts at 0. `400` if the field isn't a number, `404` if there's no such item |
| (all writes) | `403` in a collection with `"write": "server"`, whoever asks. `409 busy` if an item is being changed too fast to save; try again |
| `POST /v1/data/:collection/query` | `{ where?, orderBy?, limit?, cursor? }` → `{ items, nextCursor? }` |

## Data viewer (owners and admins; account auth)
| Method & path | Body → Response |
|---|---|
| `GET /v1/apps/:appId/data?env=prod\|preview` | → `{ env, collections: [{ name, count, hidden, lastUpdated }] }`. `count` is what you can see in the app; `hidden` is how many more there are (ADR-053) |
| `GET /v1/apps/:appId/data/:collection?env=&cursor=` | → `{ items: [Doc + ownerName], nextCursor? }` (50 per page, newest change first) |
| `PUT /v1/apps/:appId/data/:collection/:id?env=preview` | `data` → `Doc` (test data only; live data is read-only here) |
| `DELETE /v1/apps/:appId/data/:collection/:id?env=preview` | → `204` |
| `DELETE /v1/apps/:appId/data?env=preview` | → `{ deleted }` ("Reset test data") |

## Live preview on the phone (ADR-024)
| Method & path | Body → Response |
|---|---|
| `PUT /v1/apps/:appId/dev-build` | admin+ `{ manifest, files: [{ path, base64 }] }` (≤ 10 MB, needs `index.html`) → `{ build, updatedAt }`; replaces this person's preview build and dev manifest, `build` counts up |
| `GET /v1/apps/:appId/dev-build/status` | admin+ → `{ build, updatedAt }` (`?token=1` adds a fresh preview `appToken`); polled by the hub every 1.5 s while a preview is open |
| `GET /v1/apps/:appId/dev-build` | admin+ → `{ build, files: [{ path, contentType, sha256, base64 }], csp, capabilities, role, env: "preview", appToken, appTokenExpiresAt }` |
| `DELETE /v1/apps/:appId/dev-build` | → `204` |

| `POST /v1/apps/:appId/dev-build/console` | admin+ `{ lines: [{ level, text, at }] }` (≤ 100) → `{ seq }`; the last 200 lines are kept |
| `GET /v1/apps/:appId/dev-build/console?after=N` | admin+ → `{ seq, lines: [{ seq, level, text, at }] }` |
| `GET /v1/apps/:appId/errors` | admin+ → `{ errors: [{ message, count, people, firstSeen, lastSeen, versions, surface, stack }] }` (last 30 days, grouped by message) |
| `GET /v1/apps/:appId/server` | admin+ → `{ live, hooks, schedules: [{ name, cron, timezone, nextAt }] }`: whether the live version has a server, where its webhooks go, and its jobs |
| `GET /v1/apps/:appId/server/calls?env=prod\|preview&after=` | admin+ → `{ calls: [{ id, kind, name, status, ms, error, lines: [{ level, text, at }], version, at }] }`, newest first, up to 100. `kind`: `request`, `hook` or `schedule`; `version` null for live previews; `status` 0 if it never answered |
| `POST /v1/apps/:appId/server/schedules/:name/run` | admin+ `{ deploymentId? }` → `{ ok, error }`. Runs a job now: the live version's, or a draft's against test data |

Apps carry `devBuild: { build, updatedAt } | null` for admins.

## Integrations (ADR-025)
| Method & path | Body → Response |
|---|---|
| `ANY /v1/services/:name/*path` | app token. Forwarded to the app's declared service URL + path + query, with the owner's key added. Returns the service's status, body and content type. `404` undeclared, `409 missing_key`, `413` over 1 MB, `429`, `502 service_unreachable` |
| `POST /v1/exports/:appId/:collection/query` | app token. Query another app's exported collection (see ADR-025 for when it's allowed) → `{ items, nextCursor? }` |
| `GET /v1/apps/:appId/secrets` | admin+ → `{ keys: [{ service, updatedAt }] }` (never values) |
| `PUT /v1/apps/:appId/secrets/:service` (a service, or `secret:<name>` for one of `secrets`) | admin+ `{ value }` → `204` |
| `DELETE /v1/apps/:appId/secrets/:service` | admin+ → `204` |
| `GET /v1/apps/:appId/grants` | admin+ → `{ grants: [{ appId, name, icon, color, createdAt }] }` |
| `POST /v1/apps/:appId/grants` | admin+ `{ appId }` → `201` (that app may read this app's exports) |
| `DELETE /v1/apps/:appId/grants/:consumerId` | admin+ → `204` |

Apps carry `capabilities: { connects, services, reads, device }` from their live lineform.json; launch also returns
`csp` and `capabilities` for that version.

## Library cards (ADR-029; account auth)
| Method & path | Body → Response |
|---|---|
| `GET /v1/cards?date=yyyy-MM-dd` | → `{ cards: [{ appId, deploymentId, data }] }` for every app you're in whose live version has a card. `data` holds the results of the manifest's `card.data` queries, read as you with the normal access rules from production: an id query gives a document or null, others up to 20 documents. `{date}` in a query is the date you send (your local date); `{me}` is your account id |
| `POST /v1/card-data` | (app token) `{ date }` → `{ declared, data }`: the card's data in the token's env with the token's lineform.json. The editors' Card panel uses it with a live-preview token, so cards are tried against test data as they're written |
| `GET /v1/cards/:deploymentId/card.html` | → the card's self-contained page (members only). Immutable; cache it by deployment id |

## Members, for apps (app token)
`GET /v1/members` → `{ members: [{ id, name, role, isYou, picture, connection, mutual? }] }`: the people the caller can see in the token's app or group (see "Finding people"). `name` is the display
name, or the part of the email before the @; emails aren't returned. Someone who doesn't share their name with the app is "Someone", with no picture (ADR-046). SDK: `lineform.members()`, `useMembers()`.

## Errors (app token)
`POST /v1/errors` with `{ message, stack?, context? }` → `202`. Rate limit (30/min per app per user) is planned, not yet enforced.

## Members & invites (built 2026-12-24)
| Method & path | Body → Response |
|---|---|
| `GET /v1/apps/:appId/members` | admin+ → `{ members: [{ accountId, name, role, addedAt }] }`. `name` is "Someone" for people who don't share theirs with the app and whom you don't know. Never an email |
| `POST /v1/apps/:appId/members` | admin+ `{ email, role: 'admin'\|'member' }` → `201 { invited: true, members }`: sends an invitation (below); they're in once they accept. `members` (who's in now) is for admins only. `404` if there's no account (send a link), `409` if already in. Inviting again replaces the unanswered one |
| `GET /v1/apps/:appId/invitations` | admin+ → `{ invitations: [{ id, name, role, space, at }] }`: not answered yet |
| `PATCH /v1/apps/:appId/members/:accountId` | admin+ `{ role }` → `{ members }` (the owner's role can't change) |
| `DELETE /v1/apps/:appId/members/:accountId` | admin+, or yourself (`me`) to leave → `204` (the owner can't be removed). Also ends their groups, connections and requests in the app. What they added stays, and they can be invited again |
| `POST /v1/apps/:appId/invites` | admin+ `{ role, expiresInDays? (1–30, default 7), maxUses? }` → `{ id, role, expiresAt, maxUses, url }` (`url` = `<origin>/invite/<token>`, shown once; only its hash is stored) |
| `GET /v1/apps/:appId/invites` | admin+ → `{ invites }` (usable ones) |
| `DELETE /v1/apps/:appId/invites/:inviteId` | admin+ → `204` |
| `GET /v1/invites/:token` | signed in → `{ app, invitedBy, role, usable, reason, alreadyIn }` |
| `POST /v1/invites/:token/accept` | signed in → `{ appId, role, alreadyIn }` (never lowers an existing role) |

The web shell's `/invite/<token>` page and the hub's `lineform://invite/<token>` both accept invites.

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
| `ANY /v1/server/:appId/*path` | Runs the token's version's `server/index.js` with the request (path after the app id, query, body up to 1 MB). The backend gets `x-lineform-kind: request` and `x-lineform-user: { id, name, role }` from the token; callers' `Authorization`, cookies and `x-lineform-*` headers are dropped. The backend's own `fetch` reaches hosts in `connects`, and declared `services` URLs with the owner's key added (`409 missing_key` until it's set). What it prints and its errors go to the server log. Returns the backend's response. `404 no_server` if the version has none. Live-preview tokens run the server the editor sent last (`dev-token`), `502 server_failed` if it throws past its limits (50 ms CPU, 20 subrequests). `server/` files are never served from `/b/…` |
| `ANY /hooks/:appId/*path` | Webhooks (ADR-044): no sign-in. Runs the live version's server with `x-lineform-kind: hook`; the sender's `Authorization` stays, cookies and `x-lineform-*` headers are dropped. Answers are sent as JSON or plain text only, with no cookies, scripts or redirects, since the address is on the site itself. `404` if nothing live has a server, `429` over 120 a minute, `502` if it fails |

## Guest links (account auth, admin+; ADR-047, built 2026-12-30)
| Endpoint | Notes |
|---|---|
| `GET /v1/apps/:appId/guest-links` | → `{ ready, ownDoor, links: [{ id, name, url, code, group, draft, createdAt, expiresAt, people, lastUsedAt }] }`. `ready`: the live version lets guests do something. `ownDoor`: it asks who they are itself. `draft`: the version a link opens with test data, else null |
| `POST /v1/apps/:appId/guest-links` | `{ name, code?, spaceId?, deploymentId? }` → the link. `spaceId` is required in "groups" apps. `deploymentId` opens that draft with test data, for 7 days |
| `PATCH …/guest-links/:linkId` | `{ name?, code? }`. Changing or removing the code (`null`) ends the visit of everyone who came by it |
| `DELETE …/guest-links/:linkId` | Turns it off at once. What guests added stays |
| `GET /v1/apps/:appId/guests` | → `{ guests: [{ id, name, link, lastSeenAt, known, removed }] }`, the newest 100. `known`: the app's server said who they are |
| `DELETE …/guests/:guestId`, `POST …/guests/:guestId/restore` | Remove someone, or let them back in. Holds for `known` guests; anyone else can open the link again as someone new |

## Guests (no sign-in; ADR-047, built 2026-12-30)
For the page at `/g/<token>`. The link's token and the visitor's key go in the body, so they stay out of logs.

| Endpoint | Notes |
|---|---|
| `POST /v1/guest/open` | `{ token, key? }` → `{ app, step: "code" }` if the link has a code, else a launch: `{ app, step, deployment, env, bundle, csp, connects, user, info, space?, appToken?, appTokenExpiresAt?, key? }`. `step: "door"`: the app asks who they are, and there's no app token yet. `step: "in"`: they're in. `key` comes with a new visit; keep it for next time |
| `POST /v1/guest/enter` | `{ token, code?, answers? }` → the same. `403` with a message to show if it's wrong. `429` after 8 wrong tries in 15 minutes from one address, or 40 in an hour on one link |
| `POST /v1/guest/token` | `{ token, key }` → `{ appToken, appTokenExpiresAt }` |
| `POST /v1/guest/name` | `{ token, key, name }` → `{ name }`. `403` if the app's server named them |
| `POST /v1/guest/leave` | `{ token, key }`. Ends the visit |
| `POST /v1/guest/report` | `{ token, reason, details? }`: reports the app to Lineform |

Guests' app tokens work on `/v1/data/*` (as far as the collection's `guests` allows), `/v1/errors`, `/v1/live` and `/v1/server/*`, and nowhere else. Every
call checks that the visit still counts; if not, `401 guest_ended`. On `/v1/server/*` the backend gets `x-lineform-kind: guest-request` and
`x-lineform-guest` instead of a user. Items a guest changed last have `_guest: { id, name, link }` (guests don't see `link`).

## Live data (app token; ADR-032, built 2026-12-25)
`GET /v1/live` with `Upgrade: websocket` and `Sec-WebSocket-Protocol: lineform, <app token>` (browsers can't set headers
on WebSockets). Answers `101` with protocol `lineform`, then sends `{"type":"change","collection":"<name>"}` whenever
anything writes to that collection in the token's app and env (the data API, the app's server, the data viewer), or
`"*"` when test data is reset. Never document contents: refetch through the data API. Send `ping` to get `pong`
(keepalive). The connection closes (`4001`) once its token has expired. `401` without a valid token, `426` without
an upgrade.

## Connections (account auth; ADR-034)
People you know on Lineform: whoever shared an app with you, and the people in your groups. Names only, never emails.
They're for quick sharing and never give access to data; what counts in a "connections" app is below, under Connections in one app.

| Endpoint | Notes |
|---|---|
| `GET /v1/connections` | Your friends, for hubs from before ADR-036; new code uses `GET /v1/friends`. → `{ connections: [{ id, name, since, via, apps: [{ id, name, icon, color }] }] }`, newest first. `via` is the app the connection formed in; `apps` are the apps you both use |
| `DELETE /v1/connections/:id` | → `204`. Removes it for both people; nobody leaves an app, and sharing another app later won't reconnect you automatically |
| `POST /v1/apps/:appId/members` | also accepts `{ accountId, role }` for one of your friends (instead of `email`). In "connections" apps, a member inviting someone who already has the app gets the same answer as for anyone else, and it reaches them as an invitation to connect. In "connections" apps, accepting also connects you, unless `connectUs: false`. Members (not just admins) may invite people as members, and make invite links (`POST /v1/apps/:appId/invites`, role `member`), when the app's `sharing.invite` is `"everyone"`, the default |
| `GET /v1/apps/:appId/people` | any member → `{ people: [{ id, name, role, isYou, connection, friend? }], canInvite, connections, connectUs }`. `friend: true` marks your Lineform friends (never in `GET /v1/members`: apps aren't told). `connections`: whether connecting means something in this app; `connectUs`: whether sharing it connects the two people ("connections" apps). `connection` is how you stand with each: `you`, `connected`, `requested` (you asked), `incoming` (they asked), `none` |
| `GET /v1/connections/requests` | → `{ incoming: [{ id, name, appId, app, at }], outgoing: [...] }`. `id` is the other person; someone can ask in several apps |
| `POST /v1/connections/requests` | `{ to, appId }`: ask someone you can find in that app (`404` otherwise, the same whether they aren't there, can't be found or there's a block) → `{ status: "requested" }`, or `"connected"` if they'd already asked you |
| `POST /v1/connections/requests/:from/accept?app=` | Accepts the request made in that app (without `app`: the latest) → `{ status: "connected" }`. Accepting overrides an earlier removal |
| `DELETE /v1/connections/requests/:other?app=` | decline one to you, or cancel one you sent, in that app (without `app`: all of them) → `204` |

`GET /v1/members` (app token) now also returns `connection` for each member, from the point of view of the person
using the app.

## Groups (ADR-034)
For apps with `"sharing": "groups"`, each group with its own people and data. The HTTP API calls them spaces, their first
name. Everyone in the app has at least one; a personal one ("Robin's") is made the first time they open it.

- `POST /v1/apps/:appId/launch` and `POST /v1/apps/:appId/token` take an optional `spaceId` (must be one of yours,
  else `404`). Without it: the space opened last. The response adds `space: { id, name }`, `role` is your role in the
  space, and the app token carries the space: data, members, live updates and the app's server are all scoped to it.
- Members, people and invites take an optional `spaceId` (default: your current space): `POST /v1/apps/:appId/members`
  invites someone to the space (and to the app as a member), `GET /v1/apps/:appId/people?space=` lists a space, and
  `POST /v1/apps/:appId/invites` makes a link into the space. `ownSpace: true` instead makes a link to the app alone:
  the person gets their own space and doesn't see yours. Inviting needs space owner/admin, or `sharing.invite`
  `"everyone"`.

| Endpoint | Notes |
|---|---|
| `GET /v1/apps/:appId/spaces` | → `{ spaces: [{ id, name, role, people }] }`, most recently opened first |
| `POST /v1/apps/:appId/spaces` | `{ name }` → `201` the new space, with you as owner. `403` in apps without spaces |
| `PATCH /v1/apps/:appId/spaces/:spaceId` | `{ name }`: rename (space owner or admin) |
| `DELETE /v1/apps/:appId/spaces/:spaceId/members/:accountId` | leave (`me`) or remove someone (space owner/admin). The last person out deletes the space and its data; an owner leaving hands ownership to the longest-standing person |
| `GET /v1/spaces` (app token) | the SDK's `lineform.spaces.list()`: as above, plus `current` |
| `POST /v1/spaces` (app token) | `{ name }`: `lineform.spaces.create()` |

Apps with spaces can't `exports` collections (other apps read without a space).

## Invite choices, codes and asking to join (ADR-033, built 2026-12-25)
`POST /v1/apps/:appId/invites` also takes:
- `connectUs: boolean` (default `true`): in "connections" apps, whether joining connects the two people.
- `connect: "everyone" | "sharer"`: what joining does to connections, only when the app has `"choose": ["sharer"]`
  (`400` otherwise). `GET /v1/apps/:appId/people` says `sharerChooses`.
- `code: true`: the response adds `code` (`ABCD-2345`, 8 characters without 0/O/1/I/L), stored hashed like the link.
- `needsApproval: true`: accepting makes a request instead of joining.

| Endpoint | Notes |
|---|---|
| `GET /v1/invites/:token`, `GET /v1/invites/code/:code` | the invite page: adds `space?`, `connectUs` (using it would connect you with `invitedBy`), `needsApproval`, and `connectChoices: [{ id, name }]` (people the joiner may choose to connect with, when the app has `"choose": ["joiner"]`; else `null`). Codes ignore case and the dash |
| `POST /v1/invites/:token/accept`, `POST /v1/invites/code/:code/accept` | optional `{ connectUs?: boolean, connectWith?: [ids] }`; `connectUs: false` joins without connecting. `201` joined; `200` already in (in "connections" apps it still connects you, with `connected: true`); `202 { appId, pending: true, requestId }` when the invite needs approval |
| `GET /v1/apps/:appId/join-requests?space=` | app owners/admins (or the space's owners/admins) → `{ requests: [{ id, person: { id, name }, spaceId, at }] }` |
| `POST /v1/apps/:appId/join-requests/:id` | `{ approve: boolean }`. Approving joins them, with the invite's role, space and connection choices |
| `GET /v1/join-requests` | every request you can answer, across apps: `{ requests: [{ id, appId, app, space, name, at }] }` (the People pages) |

## Connections in one app (ADR-034, ADR-038)
In apps with `"sharing": "connections"`, a `shared` collection returns only the caller's
documents and those of people they're connected with **in that app** (`app_connections`). Being connected on
Lineform alone doesn't count, so connecting in one app never opens up another. Connections in an app form on joining
(unless either person turned *Share with each other* off), by accepting a request made in it, or by the app's server (`ctx.people.connect`).

- Member `connection` statuses (`GET /v1/members`, `GET /v1/apps/:appId/people`) are per app.
- `POST /v1/connections/requests` connects you straight away only if you're already connected in that app.
- `DELETE /v1/connections/:id/apps/:appId` → `204`: stop being connected in one app (the Lineform connection stays).
  `DELETE /v1/connections/:id` removes the connection everywhere, including every app.
- `GET /v1/members/requests` (app token) → `{ incoming: [{ id, name, at }], outgoing }`: requests made in this app.
- Joins, leaves and connections send `"*"` on the app's live channel, so open apps refetch their data and members.

## Finding people (ADR-035)
`GET /v1/apps/:appId/people`, `GET /v1/members` and cards' `members` queries list the same people: everyone in a group, or in
an app whose `findPeople` is `"everyone"`. Otherwise: you, your friends and requests, whoever added (or was sent) something
you can see, and with `"suggestions"` up to 20 friends of friends, with `mutual`, how many friends in common. People with a
block between you are left out, except in a group. The shell's list (`/people`) also has your
Lineform friends who show the app on their profile; the app's own list doesn't, so apps don't learn who your friends are.

## Friends and profiles (ADR-036; account auth)
Friends are for all of Lineform, need both people, and don't open anyone's data in an app.

| Method & path | Body → Response |
|---|---|
| `GET /v1/profiles/:id` | `me` works too. → `{ id, name, picture, friend, canAsk, about, apps }`. `friend`: `you`, `friends`, `requested` (you asked), `incoming`, `none`. `about` and `apps` are null unless you're friends. `apps`: `[{ id, name, icon, color, iconDesign, ownerName, get }]`, where `get` is `have`, `ask`, `asked` or `closed` (they can't share it). `404` for a stranger, a block and an unknown id alike |
| `GET /v1/me/apps` | your live apps: `{ apps: [{ id, name, …, allowed, shown }] }`. `allowed`: its owner lets it on profiles. `shown`: you show it |
| `PATCH /v1/me/apps/:appId` | `{ shown }`: your choice for this app, whatever `showApps` says |
| `GET /v1/invitations` | Invitations to apps (ADR-037) → `{ incoming: [{ id, app, space, role, from, at, alreadyIn, connectUs }], outgoing: [{ id, app, space, to, at }] }`. `alreadyIn`: you have the app, so it's to connect. `connectUs`: accepting can connect you |
| `POST /v1/invitations/:id` | `{ accept, connectUs? }` → `{ joined, appId?, spaceId? }`. `connectUs: false` joins without connecting. Declining isn't announced. `403` if whoever sent it can't add people any more |
| `DELETE /v1/invitations/:id` | whoever sent it, or the app's owner and admins → `204` |
| `GET /v1/friends` | → `{ friends: [{ id, name, picture, at, isNew, apps }], incoming, outgoing, asks: [{ askId, id, name, picture, app }], suggestions: [{ id, name, picture, via }] }`. `apps` are ones you both have, if their profile shows them. `suggestions` are people you've met by sharing an app |
| `POST /v1/friends/seen` | → `204`. Clears `isNew` |
| `POST /v1/friends/requests` | `{ to }`, someone whose profile you can see → `{ status: "requested" }`, or `"friends"` if they'd asked you. `403` if they've turned requests off |
| `POST /v1/friends/requests/:from/accept` | → `{ status: "friends" }` |
| `DELETE /v1/friends/requests/:other` | decline or cancel → `204` |
| `DELETE /v1/friends/:id` | → `204`. Connections inside apps stay |
| `DELETE /v1/friends/suggestions/:id` | don't suggest them again → `204` |
| `POST /v1/friends/link` | → `{ url, expiresAt }`: a link that works for 7 days. `DELETE /v1/friends/links` turns off all of yours |
| `GET /v1/friends/link/:token` | who it's from: `{ id, name, picture, friend }`. `POST` makes you friends |
| `POST /v1/friends/asks` | `{ personId, appId }`: ask a friend for an app on their profile |
| `POST /v1/friends/asks/:id` | `{ share }`: the friend's answer. Sharing makes the asker a member (in "groups" apps with a group of their own, in "connections" apps with a request to connect) |

## Introductions, blocking and reports (ADR-035; account auth)
| Endpoint | Notes |
|---|---|
| `GET /v1/connections/introductions` | people an app's server connected you with that you haven't seen: `{ introductions: [{ appId, app, id, name, at }] }` |
| `DELETE /v1/connections/introductions/:appId/:id` | seen it → `204` |
| `GET /v1/blocks` | who you've blocked: `{ blocked: [{ id, name, at }] }` |
| `POST /v1/blocks` | `{ personId }`, someone you share an app with, know or were asked by (`404` otherwise) → `{ blocked: true }`. Ends every connection and request between you, in every app |
| `DELETE /v1/blocks/:id` | → `204`. Doesn't reconnect you |
| `POST /v1/apps/:appId/reports` | any member: `{ personId, reason, details?, item?: { collection, id }, spaceId? }` → `{ reported: true }`. `reason`: `harassment`, `inappropriate`, `spam`, `age` (an app's rating is too low), `other`. `{ app: true, reason, details? }` reports the app itself, and only moderators see it. The item must be theirs and one you can see (`404` otherwise); the report keeps a copy |
| `GET /v1/reports` | open reports from apps you run, except about people who run them: `{ moderator, reports: [{ id, app, person, reason, details, item, aboutMakers, aboutApp, status, at }] }`. Moderators get every report Lineform hasn't closed, with `reportedBy` |
| `POST /v1/profiles/:id/reports` | `{ reason, details? }` → `{ reported: true }`. About a profile, so only moderators see it: `app` is null, `item` is a copy of the profile, and `remove_item` clears the picture and `about` |
| `POST /v1/reports/:id` | `{ action: "remove_item" \| "remove_person" \| "dismiss" }` → `{ status }`. Someone removed can't rejoin with a link (`403`); accepting an invitation from the owner or an admin lets them back in. Moderators also have `rate_16`, `rate_18`, `take_down_app` and `close_account` |
| `GET /v1/moderation` | moderators (`404` for others) → `{ apps: [{ id, name, owner, at }], accounts: [{ id, name, at, why }], rated: [{ id, name, owner, age }] }`: what's been taken down, closed (`why: "age"`: under 13) or given a higher age rating |
| `POST /v1/moderation/restore` | moderators: `{ appId }`, `{ accountId }`, or `{ ratedAppId }` to go back to its maker's rating → `{ restored: true }` |
| `POST /v1/moderation/age` | moderators: `{ email }` → `{ asked: true }`. Someone gave the wrong birth month, so they're asked again |

A taken-down app answers `403` to everyone in it, except that its owner can still read, export and delete it (`takenDown: true`). Signing in
to a closed account answers `403`. Names of people, apps and groups with a word on the list in `src/words.ts` answer `400`.

Moderators are the accounts whose emails are in the `MODERATORS` secret (docs/deploy.md).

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
`privacy_changed` 409 · `age_needed` 403 · `too_young` 403 · `doc_too_large` 413 · `quota_exceeded` 429 · `rate_limited` 429 · `build_failed` 422 · `conflict` 409 · `changed` 409 · `exists` 409 · `busy` 409 · `no_server` 404 ·
`missing_secret` 409 · `server_failed` 502 · `guest_ended` 401.
